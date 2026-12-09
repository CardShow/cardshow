// js/card-match.js: card identification matching shared by the phone and the server.
//
// Claude reads every card in a photo (with a box per card); CardSight's catalog identify (all: true) returns
// its own detections. These helpers pair the two by player last name + year, take catalog set/number/parallel
// with Claude's slab label, keep the rest as "Wrong card?" candidates, and classify each card as matched or
// needs a look. Used by:
//   - Show Mode case scan (js/show-mode-scan.js scBuildItems, js/show-mode.js smMergeIdentification), as the
//     global CardMatch (this file loads before js/show-mode.js);
//   - the Instagram listings import job (netlify/lib/listing-reader.js), through require().
// Pure functions only: no DOM, no network. Keep it that way so both sides can load it.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CardMatch = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MATCH_MIN = 0.85;   // top candidate confidence for "matched"
  const MATCH_GAP = 0.10;   // ...and its lead over the second candidate
  const CLAUDE_CONF = { high: 0.9, medium: 0.7, low: 0.4 };
  const CS_CONF = { high: 0.9, medium: 0.75, low: 0.55 };
  const GRADERS = ['PSA', 'BGS', 'CGC', 'SGC', 'TAG', 'HGA', 'GMA', 'Arena Club'];

  function graders() {
    // app.html's VALID_GRADERS wins on the phone (it may grow); the copy above is for the server.
    return (typeof VALID_GRADERS !== 'undefined' && Array.isArray(VALID_GRADERS)) ? VALID_GRADERS : GRADERS;
  }
  function titleCase(s) {
    return String(s ?? '').toLowerCase().replace(/(^|[\s\-/])([a-z])/g, (m, sep, ch) => sep + ch.toUpperCase());
  }
  function numericGrade(g) {
    const m = String(g ?? '').trim().match(/\d+(?:\.\d+)?/);
    return m ? m[0] : '';
  }
  function normGrader(g) {
    const v = String(g || '').trim();
    if (!v || /^(raw|none|ungraded|null)$/i.test(v)) return '';
    const known = graders().find(x => x.toLowerCase() === v.toLowerCase());
    return known || v.toUpperCase();
  }
  function nameTokens(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ')
      .split(/\s+/).filter(Boolean);
  }
  function namesAgree(a, b) {
    const ta = nameTokens(a), tb = nameTokens(b);
    if (!ta.length || !tb.length) return false;
    return ta[ta.length - 1] === tb[tb.length - 1];
  }
  function yearsAgree(a, b) { return !a || !b || String(a).slice(0, 4) === String(b).slice(0, 4); }

  // A cardsight-identify detection → identification fields.
  function fromCardSight(det) {
    if (!det) return null;
    return {
      source: 'cardsight',
      catalogCardId: det.catalogCardId || null,
      player: det.player || '',
      year: det.year ? String(det.year) : '',
      cardSet: det.cardSet || '',
      number: det.number || '',
      parallel: det.parallel || '',
      grader: normGrader(det.grader),
      grade: det.grade ? String(det.grade) : '',
      cert: det.certNumber || '',
      confidence: det.confidence || 'low',
    };
  }

  // One card read two ways (Claude + CardSight) → { fields, confidence, catalogCardId, candidates[], sources{} }.
  function mergeIdentification(claude, cardsight, cardsightSuggestions) {
    const c = claude, s = cardsight;
    const sources = { claude: !!c, cardsight: !!s };
    const pick = (a, b) => (a !== undefined && a !== null && a !== '' ? a : b || '');
    let fields, confidence, catalogCardId = null, candidates = [];
    if (c && s && namesAgree(c.player, s.player) && (!c.year || !s.year || c.year.slice(0, 4) === s.year.slice(0, 4))) {
      // Agreement: catalog names for set/number/parallel, Claude for the slab label.
      fields = {
        player: pick(s.player, c.player), year: pick(s.year, c.year), cardSet: pick(s.cardSet, c.cardSet),
        number: pick(s.number, c.number), parallel: pick(s.parallel, c.parallel),
        grader: pick(c.grader, s.grader), grade: pick(c.grade, s.grade), cert: pick(c.cert, s.cert),
      };
      confidence = 'high';
      catalogCardId = s.catalogCardId;
    } else if (c && s) {
      const rank = { high: 3, medium: 2, low: 1 };
      const primary = (rank[s.confidence] || 0) > (rank[c.confidence] || 0) ? s : c;
      const other = primary === s ? c : s;
      fields = Object.assign({}, primary);
      // The slab label read is independent of which catalog match wins.
      fields.grader = pick(c.grader, s.grader); fields.grade = pick(c.grade, s.grade); fields.cert = pick(c.cert, s.cert);
      confidence = primary.confidence === 'high' ? 'medium' : 'low';
      catalogCardId = primary === s ? s.catalogCardId : null;
      candidates = [other];
    } else if (c || s) {
      fields = Object.assign({}, c || s);
      confidence = (c || s).confidence;
      catalogCardId = s ? s.catalogCardId : null;
    } else {
      return { fields: null, confidence: 'none', catalogCardId: null, candidates: [], sources };
    }
    (cardsightSuggestions || []).forEach(sg => {
      const n = fromCardSight(sg);
      if (n && n.player) candidates.push(Object.assign(n, { grader: fields.grader, grade: fields.grade, cert: fields.cert }));
    });
    ['source', 'confidence', 'catalogCardId'].forEach(k => delete fields[k]);
    candidates = candidates.map(x => { const y = Object.assign({}, x); delete y.confidence; return y; });
    return { fields, confidence, catalogCardId, candidates, sources };
  }

  function validBox(b) {
    if (!Array.isArray(b) || b.length !== 4) return null;
    const v = b.map(Number);
    if (v.some(n => !isFinite(n) || n < 0 || n > 1)) return null;
    const [x, y, w, h] = v;
    if (w < 0.03 || h < 0.03 || x + w > 1.02 || y + h > 1.02) return null;
    return v;
  }

  // A case-photo card from Claude (bulk-scan shape, lowercase strings) → identification fields.
  function fromBulk(card) {
    if (!card || typeof card !== 'object') return null;
    const grade = numericGrade(card.grade);
    const grader = normGrader(card.grader);
    return {
      source: 'claude',
      player: titleCase(String(card.player || '').trim()),
      year: card.year ? String(card.year).slice(0, 9) : '',
      cardSet: titleCase(String(card.set || '').trim()),
      number: String(card.cardNumber || '').trim(),
      parallel: /^base$/i.test(String(card.parallel || '').trim()) ? '' : titleCase(String(card.parallel || '').trim()),
      grader: grader && grade ? grader : (grader || ''),
      grade: grader ? grade : '',
      cert: grader ? String(card.certNumber || '').replace(/\s+/g, '') : '',
      confidence: ['high', 'medium', 'low'].includes(card.confidence) ? card.confidence : 'low',
      notes: String(card.notes || '').trim(),
      box: validBox(card.box),
    };
  }

  function fieldsOf(x) {
    return {
      player: x.player || '', year: x.year || '', cardSet: x.cardSet || '', number: x.number || '',
      parallel: x.parallel || '', grader: x.grader || '', grade: x.grade || '', cert: x.cert || '',
    };
  }

  // Matched when the top candidate is at least MATCH_MIN and leads the next one by at least MATCH_GAP;
  // otherwise needs a look. Nothing readable at all → failed.
  function classify(candidates) {
    const top = candidates && candidates[0];
    if (!top || !(top.fields.player || top.fields.cardSet)) return 'failed';
    const second = candidates[1] ? candidates[1].confidence : 0;
    const gap = Math.round((top.confidence - second) * 1000) / 1000;
    return top.confidence >= MATCH_MIN && gap >= MATCH_GAP ? 'matched' : 'needs_review';
  }

  // Claude's cards (each with a box) paired with CardSight's detections. Agreement → 0.95 with catalog
  // set/number/parallel. Unpaired CardSight detections become low "Wrong card?" options on the unpaired
  // cards. If Claude found nothing, CardSight's detections stand alone.
  // Returns [{ box, candidates, state, note, paired }] in Claude's order.
  function buildItems(claudeCards, detections) {
    const cl = (claudeCards || []).map(fromBulk).filter(Boolean);
    const cs = (detections || []).map(raw => ({ n: fromCardSight(raw), raw }))
      .filter(d => d.n && (d.n.player || d.n.cardSet));
    const used = new Set();
    const out = cl.map(c => {
      const j = c.player ? cs.findIndex((d, i) => !used.has(i) && namesAgree(c.player, d.n.player) && yearsAgree(c.year, d.n.year)) : -1;
      let candidates;
      if (j >= 0) {
        used.add(j);
        const merged = mergeIdentification(c, cs[j].n, cs[j].raw.suggestions || []);
        candidates = [{ fields: merged.fields, confidence: 0.95, catalogCardId: merged.catalogCardId || null, source: 'both' }]
          .concat(merged.candidates.map(x => ({ fields: fieldsOf(x), confidence: 0.6, catalogCardId: x.catalogCardId || null, source: 'cardsight' })));
      } else {
        candidates = [{ fields: fieldsOf(c), confidence: CLAUDE_CONF[c.confidence], catalogCardId: null, source: 'claude' }];
      }
      return { box: c.box, notes: c.notes, candidates, paired: j >= 0 };
    });
    const leftovers = cs.filter((_, i) => !used.has(i)).map(d => d.n);
    if (!cl.length) {
      leftovers.forEach(d => out.push({
        box: null, notes: '', paired: false,
        candidates: [{ fields: fieldsOf(d), confidence: CS_CONF[d.confidence] || 0.55, catalogCardId: d.catalogCardId || null, source: 'cardsight' }],
      }));
    } else if (leftovers.length) {
      out.filter(it => !it.paired).forEach(it => {
        leftovers.forEach(d => it.candidates.push({
          fields: Object.assign(fieldsOf(d), { grader: it.candidates[0].fields.grader || d.grader, grade: it.candidates[0].fields.grade || d.grade, cert: it.candidates[0].fields.cert || d.cert }),
          confidence: 0.5, catalogCardId: d.catalogCardId || null, source: 'cardsight',
        }));
      });
    }
    return out.map(it => {
      const state = classify(it.candidates);
      return {
        box: it.box, candidates: it.candidates, state, paired: it.paired,
        note: state === 'failed' ? (it.notes || 'Couldn\'t read this one') : it.notes,
      };
    });
  }

  return {
    MATCH_MIN, MATCH_GAP, CLAUDE_CONF, CS_CONF, GRADERS,
    titleCase, numericGrade, normGrader, nameTokens, namesAgree, yearsAgree,
    fromCardSight, mergeIdentification, validBox, fromBulk, fieldsOf, classify, buildItems,
  };
});
