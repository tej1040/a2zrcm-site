// stage.js — turns the words of a scene into an animated stage.
//   1. a "director" reads the text: who is in it, where it happens, which props, what they do
//   2. a renderer draws a setting, flat-style characters and props, and animates the actions
// Nothing here is tied to one story: any scene with people, places, objects and verbs gets staged.

export function createStage(env) {
  const { ctx, LW, LH, TAU, SANS, rgba, rrect, glow, clamp01, easeOutCubic, easeOutBack, easeInOut, rnd, getK, sunAt, cloudAt } = env;
  const lerp = (a, b, k) => a + (b - a) * k;
  const GROUND = 500;
  const hash = (s) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };
  const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
  const uniq = (a) => [...new Set(a)];

  /* ================================================================== vocabulary */
  const NAMES = {
    rama: { role: "hero", skin: "#6f93ea", g: "m" }, sita: { role: "princess", g: "f" }, lakshmana: { role: "hero", g: "m" },
    bharata: { role: "hero", g: "m" }, hanuman: { role: "hero", skin: "#c98a4b", g: "m" }, sugriva: { role: "hero", g: "m" },
    ravana: { role: "villain", g: "m" }, kumbhakarna: { role: "villain", g: "m" }, vibhishana: { role: "man", g: "m" },
    krishna: { role: "hero", skin: "#5a7fe0", g: "m" }, arjuna: { role: "hero", g: "m" }, bhima: { role: "hero", g: "m" },
    karna: { role: "hero", g: "m" }, yudhishthira: { role: "king", g: "m" }, duryodhana: { role: "king", g: "m" },
    drona: { role: "sage", g: "m" }, janaka: { role: "king", g: "m" }, dasharatha: { role: "king", g: "m" },
    kaushalya: { role: "queen", g: "f" }, kaikeyi: { role: "queen", g: "f" }, sumitra: { role: "queen", g: "f" },
    vishwamitra: { role: "sage", g: "m" }, vasishtha: { role: "sage", g: "m" }, valmiki: { role: "sage", g: "m" }, narada: { role: "sage", g: "m" },
    shiva: { role: "god", skin: "#9db6ea", g: "m" }, vishnu: { role: "god", skin: "#5f86e3", g: "m" }, brahma: { role: "god", g: "m" },
    indra: { role: "god", g: "m" }, ganesha: { role: "god", g: "m" }, lakshmi: { role: "princess", g: "f" }, parvati: { role: "queen", g: "f" },
    radha: { role: "princess", g: "f" }, draupadi: { role: "princess", g: "f" }, gandhari: { role: "queen", g: "f" },
    arthur: { role: "king", g: "m" }, merlin: { role: "sage", g: "m" }, caesar: { role: "king", g: "m" }, cleopatra: { role: "queen", g: "f" },
    buddha: { role: "sage", g: "m" },
  };
  const ROLES = {
    king: "king|kings|emperor|emperors|raja|rajas|maharaja|ruler|rulers|monarch|sultan",
    queen: "queen|queens|empress|rani",
    prince: "prince|princes",
    princess: "princess|princesses",
    warrior: "warrior|warriors|soldier|soldiers|knight|knights|army|armies|fighter|fighters|guard|guards|archer|archers|hero|heroes|captain",
    sage: "sage|sages|saint|saints|monk|monks|rishi|rishis|guru|priest|priests|hermit|wizard|teacher|elder|elders",
    god: "god|gods|deity|deities|goddess",
    villain: "demon|demons|villain|villains|enemy|enemies|giant|giants|monster|monsters|rakshasa|rakshasas|devil|thief|bandit",
    woman: "woman|women|girl|girls|lady|ladies|mother|mothers|daughter|daughters|wife|wives|sister|sisters|bride",
    man: "man|men|boy|boys|father|fathers|son|sons|husband|brother|brothers|farmer|farmers|hunter|hunters|merchant|merchants|traveler|traveller|groom|bridegroom|stranger",
    child: "child|children|kid|kids|student|students|baby",
    crowd: "people|crowd|villagers|villager|citizens|assembly|audience|everyone|everybody|guests|public|courtiers|spectators|onlookers|gathering|townspeople",
  };
  const ROLE_OF = {};
  Object.entries(ROLES).forEach(([r, ws]) => ws.split("|").forEach((w) => { ROLE_OF[w] = r; }));
  const PLURAL = new Set("kings emperors rajas rulers queens princes princesses warriors soldiers knights army armies fighters guards archers heroes sages saints monks rishis priests gods deities demons villains enemies giants monsters rakshasas women girls ladies mothers daughters wives sisters men boys fathers sons brothers farmers hunters merchants children kids students elders".split(" "));
  const TITLE_WORDS = { lord: "man", sage: "sage", king: "king", queen: "queen", prince: "prince", princess: "princess", lady: "woman", saint: "sage", rishi: "sage", guru: "sage", emperor: "king", maharaja: "king", raja: "king", rani: "queen", captain: "warrior", general: "warrior", sir: "warrior", sri: "man", shri: "man" };
  const QUANT = new Set("any every each no another some many several".split(" "));
  const STOP = new Set("scene chapter part then as one the a an and but when while after before at in on of for with by from to this that these those it its he she they we you i his her their our my your who whom what where why how if so yet once every each some many all even still soon now here there however finally suddenly today yesterday tomorrow day night morning evening long back although because since until during together meanwhile later first next last also only just very more most".split(" "));
  const PREP = new Set("in at from near of across through into toward towards over under on inside outside beyond around within visited reached".split(" "));
  const IRREG = new Set("went came saw ran took gave said told stood sat fought found knew felt held made left began rose spoke walked smiled arrived".split(" "));
  const PLACE_PRE = new Set("mount mt lake river city town village kingdom forest land island valley temple palace fort port sea ocean".split(" "));
  const BOW_PRE = new Set("the a his her their this that ancient mighty great golden divine powerful heavy giant strong shiva wooden magic magical sacred legendary of my your our huge massive".split(" "));
  const PROP_OF = {
    arrow: "arrow", arrows: "arrow", sword: "sword", swords: "sword", blade: "sword", dagger: "sword", garland: "garland", garlands: "garland",
    throne: "throne", fire: "fire", flames: "fire", flame: "fire", lamp: "lamp", lamps: "lamp", diya: "lamp", lantern: "lamp", flag: "flag", flags: "flag", banner: "flag", banners: "flag",
    book: "book", books: "book", scroll: "book", letter: "book", treasure: "treasure", gold: "treasure", coins: "treasure", jewels: "treasure", staff: "staff", stick: "staff", wand: "staff",
    crown: "crown", weapon: "weapon", weapons: "weapon",
  };
  const SETTINGS = [
    ["hall", /\b(hall|palace|court|royal|swayamvara?|durbar|throne|kingdom|castle|chamber|assembly)\b/gi],
    ["temple", /\b(temple|shrine|altar|worship|ashram|monastery|prayer)\b/gi],
    ["forest", /\b(forest|jungle|woods?|grove|wilderness|trees?)\b/gi],
    ["mountain", /\b(mountains?|hills?|peak|cliff|himalaya\w*|kailash\w*|snow\w*|cave|valley)\b/gi],
    ["sea", /\b(sea|ocean|river|lake|shore|beach|island|boat|ship|bridge|waves?)\b/gi],
    ["village", /\b(village|town|city|market|house|home|street|farm|field|hut)\b/gi],
    ["battlefield", /\b(battle\w*|war|duel|arena|battlefield)\b/gi],
  ];
  const VERBS = [
    ["string", /\b(string\w*|bend\w*|pull\w*|stretch\w*)\b/i],
    ["fail", /\b(fail\w*|struggl\w*|attempt\w*|tried|tries|try|trying|could\s?not|couldn't|none\s+could|unable|cannot|can't|exhaust\w*|impossible)\b/i],
    ["break", /\b(snap\w*|broke|broken|break\w*|shatter\w*|crack\w*|destroy\w*|smash\w*|split|collaps\w*)\b/i],
    ["garland", /\b(garland\w*|wedding|married|marry|wed|betroth\w*|union|engag\w*)\b/i],
    ["lift", /\b(lift\w*|rais\w*|pick\w*|hold\w*|held|carr(?:y|ied|ies)|grab\w*|seiz\w*)\b/i],
    ["fight", /\b(fought|fight\w*|battle\w*|attack\w*|war|duel|clash\w*|defeat\w*|kill\w*|slay\w*|slew|struck|strike)\b/i],
    ["run", /\b(ran|run\w*|rush\w*|chas\w*|fled|flee\w*|escap\w*|race)\b/i],
    ["walk", /\b(walk\w*|approach\w*|step\w*|came|come|comes|arriv\w*|enter\w*|went|go|goes|move[sd]?|march\w*|reach\w*|return\w*|follow\w*|travel\w*|journey\w*|forward)\b/i],
    ["pray", /\b(pray\w*|humbl\w*|devot\w*|kneel\w*|worship\w*|bow(?:ed|ing)?\s+(?:down|to|before)|respect\w*|salut\w*|bless\w*|obeis\w*)\b/i],
    ["speak", /\b(said|say|says|ask\w*|request\w*|tell|told|spoke|speak\w*|announc\w*|declar\w*|command\w*|order(?:s|ed|ing)?|call(?:s|ed|ing)?|arrang\w*|invit\w*|decid\w*|promis\w*|explain\w*|shout\w*|organi[sz]\w*|proclaim\w*|challeng\w*)\b/i],
    ["cheer", /\b(astonish\w*|amaz\w*|cheer\w*|celebrat\w*|joy\w*|happy|applaud\w*|surpris\w*|shock\w*|gasp\w*|wonder\w*|victor\w*|triumph\w*|won|win|success\w*|rejoic\w*|delight\w*|proud)\b/i],
    ["sad", /\b(cry|cried|cries|weep\w*|sad|sadly|saddened|sorrow\w*|grief|mourn\w*|tears?|lost|die[sd]?|death|defeated)\b/i],
    ["watch", /\b(watch\w*|look\w*|observ\w*|wait\w*|silen\w*|stood|stand\w*|gaz\w*|stare\w*|saw|seen)\b/i],
    ["sit", /\b(sat|sit|sits|sitting|seated|rest|rests|rested|resting|sleep\w*|slept|meditat\w*)\b/i],
  ];
  const CARRY_OK = new Set(["walk", "run", "pray", "speak", "lift", "string", "garland", "cheer", "sad", "sit", "fight"]);
  const KIND_DUR = { walk: 1.8, run: 1.4, lift: 2.4, string: 2.2, fail: 2.4, break: 1.2, garland: 2.2, pray: 1.4, sit: 1.0 };
  const INTERACTIVE = new Set(["bow", "sword", "arrow", "garland", "staff", "book", "crown", "treasure"]);

  /* ================================================================== director */
  /* ================================================================== appearance parser */
  const COLORS = { red: "#d6333c", crimson: "#b4163a", maroon: "#7a1230", scarlet: "#e03131", orange: "#f08c00", saffron: "#f59f00", yellow: "#f7d23e", golden: "#e3b02f", gold: "#e3b02f", green: "#2f9e44", emerald: "#1f9d6a", teal: "#12a594", blue: "#2563eb", navy: "#1b2e6b", cyan: "#22b8cf", turquoise: "#25c2b3", purple: "#7048e8", violet: "#7c4dcc", pink: "#ec5b9a", magenta: "#c2185b", brown: "#7b4a26", black: "#23232a", white: "#f6f3ea", grey: "#8d949c", gray: "#8d949c", silver: "#c3cad2", cream: "#f4e9c8", peach: "#f7b58d", beige: "#d9c4a0", lavender: "#a78bfa", indigo: "#3f3fbf", khaki: "#b8a46a" };
  const SKIN_TONE = { dark: "#5b3720", deep: "#4e2e1a", dusky: "#8a5530", brown: "#a56a3c", black: "#34231a", fair: "#f6d3b0", light: "#f4c995", pale: "#f1ddd0", white: "#f3e1d3", tan: "#c68e5a", olive: "#b58a4a", wheatish: "#d9a066", bronze: "#b9773b", golden: "#e8b84a", ash: "#cdd2d6", ashen: "#cdd2d6", blue: "#5b8bf0", green: "#6bbf59", red: "#d9503f", yellow: "#f0c93c", grey: "#9aa0a6", gray: "#9aa0a6", purple: "#8a64d6", orange: "#e8873a", pink: "#f2a3b7", medium: "#d39a63", saffron: "#e8a23a", cream: "#f4e0c0" };
  const CW = Object.keys(COLORS).join("|");
  const mixHex = (h, to, k) => { const a = parseInt(h.slice(1), 16), b = parseInt(to.slice(1), 16); const m = (s) => Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k); return "#" + [16, 8, 0].map((s) => m(s).toString(16).padStart(2, "0")).join(""); };
  const lum = (h) => { const n = parseInt(h.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
  const HELD = {
    trident: /\b(trident|trishul\w*|trishool)\b/i, staff: /\b(staff|danda|walking stick|cane)\b/i, wand: /\bwand\b/i, mace: /\b(mace|gada|club)\b/i,
    flute: /\b(flute|bansuri)\b/i, spear: /\b(spear|lance|javelin)\b/i, shield: /\bshield\b/i, lotus: /\blotus\b/i, book: /\b(book|scroll|manuscript)\b/i,
    torch: /\b(torch|lantern)\b/i, umbrella: /\b(umbrella|parasol)\b/i, damaru: /\b(damaru|drum)\b/i, discus: /\b(chakra|discus|sudarshan\w*)\b/i,
    conch: /\b(conch|shankh\w*)\b/i, sceptre: /\b(sceptre|scepter)\b/i, pot: /\b(kalash|pitcher|water pot)\b/i, axe: /\b(axe|parashu|hammer)\b/i, trophy: /\b(trophy|cup)\b/i,
  };
  const DEFAULT_LOOK = {
    shiva: { bare: 1, lowerSkin: "tiger", snake: "#3b4a3f", held: "trident", thirdEye: 1, ash: 1, crescent: 1, hairStyle: "matted", beads: 1, head: "none", skin: "#aebfe8" },
    krishna: { skin: "#4a78e0", feather: 1, held: "flute", lower: "#f2c230", bare: 1, head: "crown_s", jewel: 1 },
    vishnu: { skin: "#3f67d8", lower: "#f2c230", held: "discus", jewel: 1, head: "crown" },
    hanuman: { skin: "#e8964a", held: "mace", tail: "#e8964a", bare: 1, lower: "#d9362c", head: "crown_s" },
    buddha: { hairStyle: "bald", top: "#e8890c", lower: "#e8890c", long: 1, skin: "#e8c15a", head: "none" },
    lakshmi: { held: "lotus", top: "#e84a8a", lower: "#d6336c", long: 1, head: "tiara" },
  };
  function parseLooks(full, actors, bodyOff) {
    const bounds = (i) => { let a = i, b = i; while (a > 0 && !/[.!?\n]/.test(full[a - 1])) a--; while (b < full.length && !/[.!?\n]/.test(full[b])) b++; return [a, b]; };
    const men = [];
    actors.forEach((a, ai) => { a.look = { tags: [] }; const d = DEFAULT_LOOK[a.key]; if (d) { Object.assign(a.look, d); a.look.tags.push("iconic look"); } a.pos.forEach((p) => men.push({ ai, p: p + bodyOff })); });
    men.sort((x, y) => x.p - y.p);
    const ownerOf = (q) => {
      const [ss, se] = bounds(q);
      const inS = men.filter((m) => m.p >= ss && m.p < se);
      const before = inS.filter((m) => m.p <= q);
      let owners = [];
      if (before.length) {
        owners = [before[before.length - 1].ai];
        for (let k = before.length - 2; k >= 0; k--) { // "Rama and Lakshmana wore ..."
          const gap = full.slice(before[k].p, before[k + 1].p);
          if (/^[A-Za-z’']+\s*(?:,|and|&)\s*(?:the\s+|a\s+)?$/.test(gap) && before[k].ai !== before[k + 1].ai && !/\b(wore|wearing|with|holding|carry\w*)\b/i.test(full.slice(before[k + 1].p, q))) owners.push(before[k].ai); else break;
        }
      } else if (inS.length) owners = [inS[0].ai];
      else {
        const sent = full.slice(ss, se), prior = men.filter((m) => m.p < ss);
        const want = /\b(she|her|hers)\b/i.test(sent) ? "f" : /\b(he|his|him)\b/i.test(sent) ? "m" : null;
        let pick = null;
        for (let k = prior.length - 1; k >= 0 && !pick; k--) if (!want || actors[prior[k].ai].g === want || !actors[prior[k].ai].g) pick = prior[k];
        if (!pick && prior.length) pick = prior[prior.length - 1];
        if (pick) owners = [pick.ai]; else if (actors.length) owners = [0];
      }
      return owners;
    };
    const give = (q, fn, tag) => { for (const ai of ownerOf(q)) { if (actors[ai].plural && actors[ai].role === "crowd") continue; fn(actors[ai].look); if (tag) actors[ai].look.tags.push(tag); } };
    const each = (re, fn) => { re.lastIndex = 0; let m; while ((m = re.exec(full))) fn(m, m.index); };
    const colorOf = (w) => COLORS[(w || "").toLowerCase()];

    // skin tone
    each(/\b(?:(dark|deep|light|pale|bright)[\s-]+)?([a-z]+)[\s-]*(?:skin(?:ned)?|complexion(?:ed)?)\b/gi, (m, q) => {
      const base = SKIN_TONE[m[2].toLowerCase()]; const mod = (m[1] || "").toLowerCase();
      if (!base) { if (mod && /^(dark|deep)$/.test(mod) && SKIN_TONE[mod]) { give(q, (L) => { L.skin = SKIN_TONE[mod]; }, mod + " skin"); } return; }
      let c = base; if (mod === "dark" || mod === "deep") c = SKIN_TONE[m[2].toLowerCase()] === SKIN_TONE.dark ? base : mixHex(base, "#000000", 0.35); else if (mod === "light" || mod === "pale") c = mixHex(base, "#ffffff", 0.4);
      give(q, (L) => { L.skin = c; }, (mod ? mod + " " : "") + m[2].toLowerCase() + " skin");
    });
    each(/\b(dark|fair|pale|tan|dusky|brown|blue|green)[\s-]+(?:and\s+\w+\s+)?(?=(?:man|woman|boy|girl|prince|princess|king|queen|warrior|sage|hero|god|goddess|demon)\b)/gi, (m, q) => {
      const c = SKIN_TONE[m[1].toLowerCase()]; if (c && /^(dark|fair|pale|tan|dusky|brown|blue|green)$/i.test(m[1])) give(q, (L) => { if (!L.skin) L.skin = c; }, m[1].toLowerCase() + " skin");
    });
    // hair / beard
    each(/\b(black|white|grey|gray|golden|blond\w*|red|brown|silver|auburn|ginger|blue|pink|green|purple|orange)[\s-]+(?:long\s+|short\s+|curly\s+)?(hair|locks)\b/gi, (m, q) => { const c = COLORS[m[1].toLowerCase().replace(/^blond\w*|ginger/, (x) => (x === "ginger" ? "orange" : "golden"))] || COLORS.golden; give(q, (L) => { L.hairColor = c; }, m[1].toLowerCase() + " hair"); });
    each(/\b(matted|jata\w*|dreadlocks?)\b/gi, (m, q) => give(q, (L) => { L.hairStyle = "matted"; }, "matted hair"));
    each(/\b(bald|shaved head|tonsure\w*)\b/gi, (m, q) => give(q, (L) => { L.hairStyle = "bald"; }, "bald"));
    each(/\b(long[\s-]+(?:\w+[\s-]+)?(?:hair|locks|tresses)|flowing (?:hair|locks)|braid\w*|tresses)\b/gi, (m, q) => give(q, (L) => { if (!L.hairStyle) L.hairStyle = "long"; }, "long hair"));
    each(/\b(curly|afro|short hair|cropped hair)\b/gi, (m, q) => give(q, (L) => { L.hairStyle = "curly"; }, "curly hair"));
    each(/\b(top[\s-]?knot|hair ?bun|bun)\b/gi, (m, q) => give(q, (L) => { if (!L.hairStyle) L.hairStyle = "bun"; }, "bun"));
    each(/\b(?:(white|grey|gray|black|brown|golden|red|silver)[\s-]+)?(?:(long|thick|flowing|full)[\s-]+)?(beard\w*)\b/gi, (m, q) => give(q, (L) => { L.beard = 1; if (m[1]) L.beardColor = COLORS[m[1].toLowerCase()]; if (m[2]) L.beardLong = 1; }, (m[1] ? m[1].toLowerCase() + " " : "") + "beard"));
    each(/\b(moustache|mustache|handlebar)\b/gi, (m, q) => give(q, (L) => { L.mustache = 1; }, "moustache"));
    // clothing
    each(/\b(tiger|leopard|cheetah|lion|deer|antelope|bear|zebra|animal)[\s-]*(?:skin|hide|fur|pelt|print|striped)/gi, (m, q) => give(q, (L) => { L.lowerSkin = m[1].toLowerCase(); }, m[1].toLowerCase() + " skin garment"));
    each(/\b(bare[\s-]*chest\w*|shirtless|topless|half[\s-]naked|bare[\s-]*torso|bare[\s-]*body)\b/gi, (m, q) => give(q, (L) => { L.bare = 1; }, "bare chest"));
    const NOUN = "robes?|dress|saree|sari|gown|lehenga|dhoti|lungi|shirt|kurta|tunic|cloak|cape|coat|jacket|armou?r|clothes|clothing|garments?|attire|outfit|uniform|suit|vest|shawl|scarf|skirt|trousers|pants|turban|hat|cap|veil|dupatta|headband|crown|helmet|hood";
    const applyGarment = (L, noun, col, name) => {
      noun = noun.toLowerCase();
      if (/^(robes?|dress|saree|sari|gown|lehenga|skirt)$/.test(noun)) { L.top = col; L.lower = col; L.long = 1; L.bare = 0; }
      else if (/^(dhoti|lungi|trousers|pants)$/.test(noun)) { L.lower = col; if (L.long == null) L.long = 0; }
      else if (/^(shirt|kurta|tunic|vest|jacket|coat|clothes|clothing|garments?|attire|outfit|uniform|suit)$/.test(noun)) { L.top = col; L.bare = 0; if (/suit|uniform|outfit/.test(noun)) L.lower = col; }
      else if (/^(cloak|cape)$/.test(noun)) L.cape = col;
      else if (/^armou?r$/.test(noun)) { L.armor = 1; L.top = col; L.bare = 0; }
      else if (/^(shawl|scarf|dupatta)$/.test(noun)) L.scarf = col;
      else { L.head = noun === "dupatta" ? "veil" : noun; L.headColor = col; }
    };
    each(new RegExp("\\b(" + CW + ")[\\s-]+(?:and[\\s-]+(?:" + CW + ")[\\s-]+)?(" + NOUN + ")\\b", "gi"), (m, q) => give(q, (L) => applyGarment(L, m[2], COLORS[m[1].toLowerCase()]), m[1].toLowerCase() + " " + m[2].toLowerCase()));
    each(new RegExp("\\b(?:wore|wear|wears|wearing|dressed in|clad in|donned|draped in)\\s+(?:a|an|his|her|the)?\\s*(" + CW + ")\\b(?![\\s-]+(?:" + NOUN + "))", "gi"), (m, q) => give(q, (L) => { if (!L.top || L.bare) { L.top = COLORS[m[1].toLowerCase()]; L.bare = 0; } }, m[1].toLowerCase() + " clothes"));
    each(new RegExp("(?<![A-Za-z-])(?<!(?:" + CW + ")[\\s-])(armou?r|cloak|cape|turban|helmet|hood|veil|crown|hat|cap|headband)\\b", "gi"), (m, q) => give(q, (L) => { const w = m[1].toLowerCase(); if (/^armou?r$/.test(w)) { L.armor = 1; } else if (/^(cloak|cape)$/.test(w)) { if (!L.cape) L.cape = "#b4163a"; } else if (!L.head || L.head === "none") { L.head = w; L.headColor = L.headColor || (w === "turban" ? "#f1ece0" : w === "hat" ? "#6b4a2a" : null); } }, m[1].toLowerCase()));
    each(/\b(pointed|pointy|conical|witch'?s?|wizard'?s?)\s+(?:\w+\s+)?hat\b/gi, (m, q) => give(q, (L) => { L.head = "hat"; L.hatPointed = 1; }, "pointed hat"));
    each(/\b(glasses|spectacles)\b/gi, (m, q) => give(q, (L) => { L.glasses = 1; }, "glasses"));
    // accessories
    each(new RegExp("\\b(?:(" + CW + ")[\\s-]+)?(snakes?|serpents?|cobras?)\\b", "gi"), (m, q) => give(q, (L) => { L.snake = m[1] ? COLORS[m[1].toLowerCase()] : "#3b4a3f"; }, "snake"));
    each(/\bthird eye\b/gi, (m, q) => give(q, (L) => { L.thirdEye = 1; }, "third eye"));
    each(/\b(crescent|half[\s-]moon)\b/gi, (m, q) => give(q, (L) => { L.crescent = 1; }, "crescent moon"));
    each(/\b(vibhuti|ash(?:es)?\b|ash[\s-]smeared|smeared with ash)/gi, (m, q) => give(q, (L) => { L.ash = 1; }, "sacred ash"));
    each(/\b(rudraksha|prayer beads|mala|beads)\b/gi, (m, q) => give(q, (L) => { L.beads = 1; }, "beads"));
    each(/\b(necklaces?|pearls|jewel(?:l)?ery|ornaments|gems|pendant|jewels)\b/gi, (m, q) => give(q, (L) => { L.jewel = 1; }, "jewellery"));
    each(/\bearrings?\b/gi, (m, q) => give(q, (L) => { L.earrings = 1; }, "earrings"));
    each(/\b(bangles?|bracelets?)\b/gi, (m, q) => give(q, (L) => { L.bangles = 1; }, "bangles"));
    each(/\b(halo|aura|radiant)\b/gi, (m, q) => give(q, (L) => { L.halo = 1; }, "halo"));
    each(/\bwings?\b/gi, (m, q) => give(q, (L) => { L.wings = 1; }, "wings"));
    each(/\btail\b/gi, (m, q) => give(q, (L) => { L.tail = L.tail || "#8a5a2b"; }, "tail"));
    each(/\bhorns?\b/gi, (m, q) => give(q, (L) => { L.head = "horns"; }, "horns"));
    each(/\b(peacock feather|feather)\b/gi, (m, q) => give(q, (L) => { L.feather = 1; }, "feather"));
    each(/\b(tilak|tika)\b/gi, (m, q) => give(q, (L) => { L.tilak = 1; }, "tilak"));
    each(/\bbindi\b/gi, (m, q) => give(q, (L) => { L.bindi = 1; }, "bindi"));
    each(/\b(clean[\s-]shaven)\b/gi, (m, q) => give(q, (L) => { L.beard = 0; }, "clean-shaven"));
    // things carried
    for (const [kind, re] of Object.entries(HELD)) each(new RegExp(re.source, "gi"), (m, q) => give(q, (L) => { L.held = kind; }, kind));
    return actors.some((a) => a.look.tags.length);
  }

  function plan(scene) {
    const title = scene.title || "", body = scene.text || "";
    const full = (title ? title + ". " : "") + body;
    const bodyOff = title ? title.length + 2 : 0;
    const toks = [];
    for (const m of full.matchAll(/[A-Za-z][A-Za-z]*(?:['’][A-Za-z]+)?/g)) {
      toks.push({ w: m[0], l: m[0].replace(/['’]s$/i, "").toLowerCase(), cap: /^[A-Z]/.test(m[0]), i: m.index });
    }
    const atStart = (tk) => { let k = tk.i - 1; while (k >= 0 && /[\s"'“‘(]/.test(full[k])) k--; return k < 0 || /[.!?—–:\n-]/.test(full[k]); };
    const sentenceOf = (i) => {
      let a = i, b = i;
      while (a > 0 && !/[.!?]/.test(full[a - 1])) a--;
      while (b < full.length && !/[.!?]/.test(full[b])) b++;
      return full.slice(a, b);
    };

    // ---- cast
    const actors = [];
    const addActor = (key, def) => {
      let k = actors.findIndex((a) => a.key === key);
      if (k < 0) { if (actors.length >= 5) return -1; actors.push({ key, ...def, pos: [] }); k = actors.length - 1; }
      return k;
    };
    for (let ti = 0; ti < toks.length; ti++) {
      const tk = toks[ti], prev = toks[ti - 1], next = toks[ti + 1], prev2 = toks[ti - 2];
      let k = -1;
      const nm = NAMES[tk.l];
      if (nm) {
        if (nm.role === "god" && prev && (prev.l === "of" || (prev.l === "lord" && prev2 && prev2.l === "of"))) continue; // "the bow of Lord Shiva"
        if (next && (PROP_OF[next.l] || next.l === "bow" || next.l === "bows")) continue; // "the Shiva bow": a name used as an adjective
        k = addActor(tk.l, { name: cap(tk.l), role: nm.role, g: nm.g, skin: nm.skin, plural: false });
      } else if (tk.cap && !STOP.has(tk.l) && !ROLE_OF[tk.l] && !TITLE_WORDS[tk.l] && !PROP_OF[tk.l] && tk.l !== "bow") {
        if (VERBS.some(([, re]) => re.test(tk.l))) continue; // "Princes Fail"
        if (prev && PLACE_PRE.has(prev.l)) continue; // "Mount Kailash", "River Ganga"
        if (SETTINGS.some(([, re]) => { re.lastIndex = 0; return re.test(tk.l); })) continue;
        const titleBefore = prev && !PLURAL.has(prev.l) && (TITLE_WORDS[prev.l] || ROLE_OF[prev.l]);
        const inBody = tk.i >= bodyOff;
        const afterPrep = prev && PREP.has(prev.l);
        const nextCh = full[tk.i + tk.w.length];
        const verbNext = next && (/ed$/.test(next.l) || IRREG.has(next.l) || nextCh === ",");
        if (titleBefore || (inBody && !afterPrep && (!atStart(tk) || verbNext))) {
          const she = /\b(she|her|hers|herself|queen|princess|daughter|mother|wife|girl|lady|woman|bride)\b/i.test(sentenceOf(tk.i));
          const role = titleBefore ? (TITLE_WORDS[prev.l] || ROLE_OF[prev.l]) : (she ? "woman" : "man");
          k = addActor(tk.l, { name: cap(tk.l), role, g: she ? "f" : "m", plural: false });
        }
      } else if (ROLE_OF[tk.l] && !(prev && QUANT.has(prev.l))) {
        if (next && next.cap && !STOP.has(next.l) && !ROLE_OF[next.l] && !atStart(next)) continue; // "King Arthur" -> the name handles it
        const role = ROLE_OF[tk.l];
        const plural = PLURAL.has(tk.l) || role === "crowd";
        const named = !plural ? actors.findIndex((a) => a.role === role && !a.plural && a.name) : -1;
        k = named >= 0 ? named : addActor(role + (plural ? "*" : ""), { name: null, role, g: null, plural });
      }
      if (k >= 0 && tk.i >= 0) actors[k].pos.push(tk.i - bodyOff);
    }

    // ---- props
    const props = [];
    const addProp = (kind) => { let k = props.findIndex((p) => p.kind === kind); if (k < 0 && props.length < 3) { props.push({ kind, pos: [] }); k = props.length - 1; } return k; };
    const weaponPos = [];
    for (let ti = 0; ti < toks.length; ti++) {
      const tk = toks[ti], prev = toks[ti - 1], next = toks[ti + 1];
      let kind = PROP_OF[tk.l];
      if (tk.l === "bow" || tk.l === "bows") {
        const verb = next && /^(down|to|before|low|in|as)$/.test(next.l) && !(prev && BOW_PRE.has(prev.l));
        kind = (prev && BOW_PRE.has(prev.l)) || (!verb && prev && !ROLE_OF[prev.l] && !prev.cap) ? "bow" : null;
      }
      if (!kind) continue;
      if (kind === "weapon") { weaponPos.push(tk.i - bodyOff); continue; }
      const k = addProp(kind);
      if (k >= 0) props[k].pos.push(tk.i - bodyOff);
    }
    if (weaponPos.length) {
      let k = props.findIndex((p) => p.kind === "bow");
      if (k < 0) k = props.findIndex((p) => p.kind === "sword");
      if (k < 0) k = addProp("sword");
      if (k >= 0) props[k].pos.push(...weaponPos);
    }

    // ---- appearance (skin, clothes, accessories, carried items)
    parseLooks(full, actors, bodyOff);
    const heldAny = (set) => actors.some((a) => a.look && set.includes(a.look.held));
    for (let i = props.length - 1; i >= 0; i--) {
      const k = props[i].kind;
      if ((k === "staff" && heldAny(["staff", "wand"])) || (k === "book" && heldAny(["book"])) || (k === "crown" && actors.some((a) => a.look && a.look.head === "crown")) || (k === "lamp" && heldAny(["torch"]))) props.splice(i, 1);
    }

    // ---- setting
    let setting = "landscape", best = 0;
    for (const [name, re] of SETTINGS) {
      const n = (full.match(re) || []).length;
      if (n > best) { best = n; setting = name; }
    }
    if (setting === "landscape" && props.some((p) => p.kind === "throne")) setting = "hall";
    const night = /\b(night|midnight|moon\w*|dark\w*|stars?)\b/i.test(full);

    // ---- clauses -> beats
    const clauses = [];
    const pushClause = (s, e) => { if (body.slice(s, e).trim().length) clauses.push({ s, e, txt: body.slice(s, e) }); };
    const splitConj = (s, e) => {
      const seg = body.slice(s, e);
      let last = 0;
      for (const m of seg.matchAll(/\s(?:and|but|then|while|as|when|so|although|after)\s/gi)) { pushClause(s + last, s + m.index); last = m.index + 1; }
      pushClause(s + last, e);
    };
    let pos = 0;
    for (const m of body.matchAll(/[,;:.!?—–]+/g)) { splitConj(pos, m.index); pos = m.index + m[0].length; }
    splitConj(pos, body.length);

    const seq = /one after another|one by one|in turn|each of|every one|turn/i.test(full);
    const beats = [];
    let carry = [], lastObj = -1;
    for (const c of clauses) {
      let kind = null, vi = -1;
      for (const [k, re] of VERBS) { const m = re.exec(c.txt); if (m) { kind = k; vi = c.s + m.index; break; } }
      const inC = [];
      actors.forEach((a, ai) => a.pos.forEach((p) => { if (p >= c.s && p < c.e) inC.push({ ai, p }); }));
      inC.sort((x, y) => x.p - y.p);
      const before = uniq(inC.filter((x) => kind == null || x.p < vi).map((x) => x.ai));
      const after = uniq(inC.filter((x) => kind != null && x.p >= vi).map((x) => x.ai));
      const propIn = props.findIndex((pr) => pr.pos.some((p) => p >= c.s && p < c.e));
      if (!kind) { if (before.length) carry = before; continue; }

      let subs = before.length ? before : (CARRY_OK.has(kind) ? carry : []);
      let obj = after.find((a) => !subs.includes(a));
      if (kind === "cheer" && after.length) { subs = after; obj = undefined; }
      if (kind === "garland") {
        const hasWord = /garland|necklace/i.test(c.txt);
        if (obj === undefined) obj = lastObj >= 0 ? lastObj : actors.findIndex((_, i) => !subs.includes(i));
        if (!hasWord) kind = "union";
      }
      if (kind === "fight" && subs.length && obj === undefined) obj = actors.findIndex((_, i) => !subs.includes(i));
      let prop = propIn;
      if (kind === "break" && prop < 0) prop = props.findIndex((p) => p.kind === "bow" || p.kind === "sword");
      if (kind === "lift" && prop < 0) { if (before.length) carry = before; continue; } // "holding a trident" is a look, not an action
      if (kind === "garland" && prop < 0) prop = addProp("garland");

      if (!subs.length) {
        // no actor does it: the object itself reacts (e.g. "the weapon snapped", "the challenge was to lift the bow")
        if (kind === "break" && prop >= 0) beats.push({ s: c.s, kind: "break", subs: [], prop, obj: null, tgt: null });
        else if ((kind === "lift" || kind === "string" || kind === "fail") && prop >= 0) beats.push({ s: c.s, kind: "show", subs: [], prop, obj: null, tgt: null });
        continue;
      }
      if (subs.length) carry = subs;
      if (obj !== undefined && obj >= 0) lastObj = obj;
      let tgt = null;
      if (obj !== undefined && obj >= 0) tgt = { type: "actor", i: obj };
      else if (prop >= 0 && (kind === "walk" || kind === "run")) tgt = { type: "prop", i: prop };
      const bs = kind === "union" ? uniq([...subs, ...(obj >= 0 && obj !== undefined ? [obj] : [])]) : subs;
      beats.push({ s: c.s, kind, subs: bs, prop: prop >= 0 ? prop : null, obj: obj >= 0 ? obj : null, tgt, text: c.txt, seq: seq && subs.some((a) => actors[a].plural) });
    }
    const len = Math.max(1, body.length);
    beats.sort((a, b) => a.s - b.s);
    beats.forEach((b, i) => { b.f0 = b.s / len; b.f1 = i + 1 < beats.length ? beats[i + 1].s / len : 1; });

    // ---- layout
    const throneOn = (setting === "hall" || setting === "temple") && actors.some((a) => a.role === "king" && !a.plural);
    const PX0 = throneOn ? 760 : 840;
    const interactive = props.filter((p) => INTERACTIVE.has(p.kind));
    props.forEach((p) => {
      if (p.kind === "fire") p.x = 150; else if (p.kind === "lamp") p.x = 1130; else if (p.kind === "flag") p.x = 1190; else if (p.kind === "throne") p.x = 1085;
      else { const idx = interactive.indexOf(p); p.x = PX0 + [0, 140, -140][idx] ; }
    });
    const nGroups = actors.filter((a) => a.plural && a.role !== "crowd").length;
    const figs = [];
    const nNon = actors.filter((a) => a.role !== "crowd").reduce((t, a) => t + (a.plural ? (nGroups > 1 ? 2 : 3) : 1), 0);
    const zoom = nNon <= 1 ? 1.75 : nNon <= 2 ? 1.55 : nNon <= 3 ? 1.35 : nNon <= 5 ? 1.15 : 1;
    const makeFigs = (ai, x, order) => {
      const a = actors[ai];
      const n = a.plural ? (a.role === "crowd" ? 9 : nGroups > 1 ? 2 : 3) : 1;
      for (let gi = 0; gi < n; gi++) {
        const crowd = a.role === "crowd";
        const hh = hash((a.key || a.role) + gi);
        const role = crowd ? ["man", "woman", "man", "child", "prince", "woman", "sage", "man", "woman"][gi % 9] : a.role;
        const spacing = crowd ? 124 : 96;
        const fx = crowd ? 100 + gi * ((LW - 200) / (n - 1)) : x + (gi - (n - 1) / 2) * spacing;
        figs.push({
          ai, gi, n, role, name: a.name, g: a.g, look: crowd ? null : a.look,
          x0: fx, y0: crowd ? GROUND - 30 + (gi % 2) * 10 : GROUND + (n > 1 ? (gi % 2) * -12 : 0),
          sc: (crowd ? 0.7 : role === "child" ? 0.72 : n > 1 ? 0.94 : 1) * (crowd ? 1 : zoom),
          back: crowd, phase: (hh % 628) / 100, skinIdx: hh % 5, hue: hh % 6, skin: a.skin, order,
          popDelay: crowd ? gi * 0.05 : order * 0.14,
        });
      }
    };
    const flow = [];
    let order = 0;
    actors.forEach((a, ai) => { if (a.role === "crowd") makeFigs(ai, 0, order++); else flow.push(ai); });
    const kingAi = throneOn ? actors.findIndex((a) => a.role === "king" && !a.plural) : -1;
    const queenAi = kingAi >= 0 ? actors.findIndex((a, i) => i !== kingAi && !a.plural && (a.role === "princess" || a.role === "queen" || a.g === "f")) : -1;
    const left = 230, right = interactive.length ? PX0 - 170 : 1040;
    const rest = flow.filter((ai) => ai !== kingAi && ai !== queenAi);
    const wts = rest.map((ai) => (actors[ai].plural ? 1.7 : 1));
    const W = wts.reduce((a, b) => a + b, 0) || 1;
    let cur = 0;
    rest.forEach((ai, i) => { const x = left + ((cur + wts[i] / 2) / W) * (right - left); cur += wts[i]; makeFigs(ai, x, order++); });
    const alone = rest.length === 0 && !interactive.length;
    const kingX = alone ? 820 : 1090;
    if (kingAi >= 0) makeFigs(kingAi, kingX, order++);
    if (queenAi >= 0) makeFigs(queenAi, kingX - 150, order++);
    figs.sort((a, b) => a.order - b.order);

    beats.forEach((bt) => { bt.figs = figs.filter((f) => bt.subs.includes(f.ai)); });
    const u0 = title ? (title.length + 1) / (title.length + 2 + body.length) : 0;
    return { actors, props, beats, figs, setting, night, throneOn, kingAi, throneX: kingAi >= 0 ? kingX : 1090, u0, u1: 0.98, sceneKey: full };
  }

  const cache = new WeakMap();
  function getPlan(scene) {
    const key = (scene.title || "") + "\u0000" + (scene.text || "");
    let c = cache.get(scene);
    if (!c || c.key !== key) { c = { key, p: plan(scene) }; cache.set(scene, c); }
    return c.p;
  }
  function summary(scene) {
    const p = getPlan(scene);
    return p.actors.map((a) => (a.name || (a.role === "crowd" ? "a crowd" : a.plural ? a.role + "s" : "a " + a.role)) + (a.look && a.look.tags.length ? " (" + uniq(a.look.tags.filter((t) => t !== "iconic look")).join(", ") + (a.look.tags.includes("iconic look") ? (a.look.tags.length > 1 ? ", " : "") + "traditional look" : "") + ")" : ""));
  }
  function describe(scene) {
    const p = getPlan(scene);
    return { cast: p.actors.length, props: p.props.length, setting: p.setting };
  }

  /* ================================================================== character looks */
  const SKINS = ["#f4c995", "#e3ac72", "#c98d58", "#a56a3c", "#7e4a28"];
  const STYLE = {
    king:     { top: "#b0203f", trim: "#f5c542", lower: "#7a1230", long: true,  head: "crown",   hair: "#1b1b1b", jewel: true, legs: "#7a1230", shoe: "#3a0f1a" },
    queen:    { top: "#6f3fd1", trim: "#f5c542", lower: "#4b2a99", long: true,  head: "tiara",   hair: "#1b1b1b", longHair: true, jewel: true, legs: "#4b2a99", shoe: "#2b1766" },
    prince:   { top: "#1c6fc2", trim: "#f5c542", lower: "#f3e9d2", long: false, head: "crown_s", hair: "#1b1b1b", sash: true, legs: "#e8d9b8", shoe: "#5a3a1a" },
    princess: { top: "#e0457b", trim: "#f5c542", lower: "#b02a5c", long: true,  head: "tiara",   hair: "#1b1b1b", longHair: true, bindi: true, jewel: true, legs: "#b02a5c", shoe: "#5a1a33" },
    warrior:  { top: "#5c636a", trim: "#c9ced3", lower: "#3b4045", long: false, head: "helmet",  hair: "#2a2a2a", armor: true, legs: "#3b4045", shoe: "#222" },
    sage:     { top: "#f08c00", trim: "#fff0c2", lower: "#d9730d", long: true,  head: "topknot", hair: "#f3f3f3", beard: true, tilak: true, legs: "#d9730d", shoe: "#6b4a2a" },
    god:      { top: "#4a63e0", trim: "#ffd43b", lower: "#f5c542", long: false, head: "crown",   hair: "#1b1b1b", halo: true, jewel: true, legs: "#f5c542", shoe: "#a87a1a" },
    villain:  { top: "#6e1013", trim: "#ff8787", lower: "#3b0a0c", long: false, head: "horns",   hair: "#111", angry: true, armor: true, legs: "#3b0a0c", shoe: "#150304" },
    woman:    { top: "#b24bd8", trim: "#ffd43b", lower: "#8a2fae", long: true,  head: "none",    hair: "#1b1b1b", longHair: true, bindi: true, legs: "#8a2fae", shoe: "#4a1763" },
    man:      { top: "#1c7ed6", trim: "#ffffff", lower: "#f3e9d2", long: false, head: "none",    hair: "#1b1b1b", legs: "#e8d9b8", shoe: "#5a3a1a" },
    child:    { top: "#fab005", trim: "#ffffff", lower: "#3b82f6", long: false, head: "none",    hair: "#1b1b1b", legs: "#3b82f6", shoe: "#5a3a1a" },
    hero:     { top: "#2f9e44", trim: "#f5c542", lower: "#f5c542", long: false, head: "crown_s", hair: "#1b1b1b", sash: true, tilak: true, legs: "#e9c46a", shoe: "#6b4a1a" },
  };
  const CROWD_TOPS = ["#e8590c", "#1971c2", "#2f9e44", "#c2255c", "#7048e8", "#f08c00"];
  function styleOf(fig) {
    const s = { ...(STYLE[fig.role] || STYLE.man) };
    if (fig.back) { s.top = CROWD_TOPS[fig.hue]; if (fig.role === "woman") s.lower = s.top; }
    s.skin = fig.skin || (fig.role === "god" ? "#8fb2ff" : fig.role === "villain" ? "#d4503c" : SKINS[fig.skinIdx]);
    const L = fig.look;
    if (L && !fig.back) {
      if (L.skin) s.skin = L.skin;
      if (L.top) s.top = L.top;
      if (L.lower) { s.lower = L.lower; s.legs = L.lower; }
      if (L.long != null) s.long = !!L.long;
      if (L.bare) { s.top = s.skin; s.bare = true; s.sash = false; s.armor = false; }
      if (L.armor) { s.armor = true; if (!L.top) { s.top = "#8c949c"; s.bare = false; } }
      if (L.lowerSkin) { s.lowerSkin = L.lowerSkin; s.long = false; }
      if (L.hairColor) s.hair = L.hairColor;
      if (L.hairStyle) { s.hairStyle = L.hairStyle; if (L.hairStyle === "long") s.longHair = true; if (L.hairStyle === "bald") { s.beard = s.beard && false; } }
      if (L.beard != null) s.beard = !!L.beard;
      if (L.beardColor) s.beardColor = L.beardColor;
      s.beardLong = !!L.beardLong; s.mustache = !!L.mustache;
      for (const k of ["cape", "scarf", "snake", "thirdEye", "crescent", "ash", "beads", "earrings", "bangles", "wings", "tail", "feather", "glasses", "held", "headColor", "hatPointed"]) if (L[k]) s[k] = L[k];
      if (L.jewel) s.jewel = true;
      if (L.halo) s.halo = true;
      if (L.tilak) s.tilak = true;
      if (L.bindi) s.bindi = true;
      if (L.head) s.head = L.head === "turban" || L.head === "hat" || L.head === "cap" || L.head === "veil" || L.head === "hood" || L.head === "headband" || L.head === "crown" || L.head === "helmet" || L.head === "horns" || L.head === "none" || L.head === "crown_s" || L.head === "tiara" ? L.head : s.head;
      if (L.hairStyle === "bald" && (!L.head || L.head === "none")) s.head = "none";
    }
    s.dark = lum(s.skin) < 0.36;
    s.skinShade = s.skin;
    return s;
  }

  /* ================================================================== poses & actions */
  const POSE = {
    down:     { aL: 0.15, eL: 0.15, aR: 0.15, eR: 0.15 },
    hold:     { aL: 0.35, eL: 4.1, aR: 0.35, eR: 4.1 },      // forearms meet in front of the belly
    overhead: { aL: 2.9, eL: 0.1, aR: 2.9, eR: 0.1 },
    cheer:    { aL: 2.5, eL: 0.35, aR: 2.5, eR: 0.35 },
    namaste:  { aL: 0.55, eL: 3.4, aR: 0.55, eR: 3.4 },      // palms together at the chest
    awe:      { aL: 1.3, eL: 2.2, aR: 1.3, eR: 2.2 },        // hands up beside the face
    speak:    { aL: 0.15, eL: 0.2, aR: 1.9, eR: 0.7 },
    string:   { aL: 1.35, eL: 0.2, aR: 0.9, eR: 2.3 },
    place:    { aL: 1.9, eL: 0.5, aR: 1.9, eR: 0.5 },
  };
  const mixPose = (st, pose, k) => { for (const f in pose) st[f] = lerp(st[f], pose[f], k); };

  function baseState(fig, tScene) {
    return {
      x: fig.x0, dy: 0, kneel: 0, lean: 0, dip: 0, jump: 0, shake: 0, walking: 0, face: fig.role === "villain" ? "angry" : "neutral",
      aL: 0.15, eL: 0.15, aR: fig.look && fig.look.held && !fig.back ? 0.3 : 0.15, eR: fig.look && fig.look.held && !fig.back ? -0.12 : 0.15, hold: null, liftP: 0, bend: 0, swordA: 0, speak: 0, sweat: 0, tears: 0, sparkle: 0, hearts: 0,
      aura: 0, neckGarland: 0, brokenP: 0, placeP: 0,
      pop: easeOutBack(clamp01((tScene - 0.1 - fig.popDelay) / 0.5)),
    };
  }
  const figOf = (P, ai) => P.figs.find((f) => f.ai === ai);

  function winOf(bt, fig) {
    const list = bt.figs || [];
    const n = list.length;
    if (n <= 1) return [bt.f0, bt.f1];
    const idx = Math.max(0, list.indexOf(fig));
    const span = bt.f1 - bt.f0;
    if (bt.seq) return [bt.f0 + (span * idx) / n, bt.f0 + (span * (idx + 1)) / n];
    const off = span * 0.4 * (idx / Math.max(1, n - 1));
    return [bt.f0 + off, bt.f0 + off + span * 0.6];
  }

  function applyBeat(st, bt, p, tb, fig, P, T) {
    const e = easeInOut(p);
    const prop = bt.prop != null ? P.props[bt.prop] : null;
    const dir = fig.x0 < 640 ? 1 : -1;
    const standAt = (px) => px + (fig.x0 < px ? -96 : 96);
    switch (bt.kind) {
      case "walk": case "run": {
        let tx;
        if (bt.tgt && bt.tgt.type === "actor") { const tf = figOf(P, bt.tgt.i); tx = tf ? standAt0(tf.x0, st.x) : st.x; }
        else if (bt.tgt && bt.tgt.type === "prop") tx = standAt0(P.props[bt.tgt.i].x, st.x, 100);
        else tx = fig.x0 + (640 - fig.x0) * 0.5;
        st.x = lerp(st.x, tx, e);
        st.walking = p > 0 && p < 1 ? 1 : 0;
        break;
      }
      case "lift": case "string": {
        const stand = prop ? standAt(prop.x) : st.x;
        const pw = clamp01(p / 0.22);
        st.x = lerp(st.x, stand, easeInOut(pw));
        st.walking = pw > 0 && pw < 1 ? 1 : 0;
        const q = clamp01((p - 0.22) / 0.78);
        if (q <= 0) break;
        st.hold = prop ? prop.kind : null;
        if (bt.kind === "lift") {
          const reach = easeInOut(clamp01(q / 0.35)), up = easeInOut(clamp01((q - 0.35) / 0.65));
          mixPose(st, POSE.hold, reach); mixPose(st, POSE.overhead, up);
          st.liftP = up; st.kneel = 0.3 * Math.sin(Math.min(1, q / 0.35) * Math.PI) * (1 - up);
          st.aura = up; st.face = up > 0.5 ? "joy" : "neutral";
        } else {
          mixPose(st, POSE.hold, easeInOut(clamp01(q / 0.25)));
          mixPose(st, POSE.string, easeInOut(clamp01((q - 0.25) / 0.5)));
          st.bend = easeInOut(clamp01((q - 0.25) / 0.6));
          st.shake = q > 0.55 ? 1 : 0; st.face = q > 0.4 ? "strain" : "neutral"; st.aura = st.bend * 0.6; st.sweat = q > 0.6 ? 1 : 0;
        }
        break;
      }
      case "fail": {
        const stand = prop ? standAt(prop.x) : st.x;
        const pw = clamp01(p / 0.2);
        st.x = lerp(st.x, stand, easeInOut(pw));
        st.walking = pw > 0 && pw < 1 ? 1 : 0;
        const q = clamp01((p - 0.2) / 0.8);
        if (q <= 0) break;
        const h = easeInOut(clamp01(q / 0.2));
        mixPose(st, POSE.hold, h);
        if (q < 0.65) {
          st.hold = prop ? prop.kind : null; st.liftP = 0.14 * Math.abs(Math.sin(tb * 7)); st.shake = 1; st.sweat = 1; st.face = "strain";
        } else {
          const s = easeInOut((q - 0.65) / 0.35);
          mixPose(st, POSE.down, s); st.dip = s; st.kneel = 0.18 * s; st.face = "sad"; st.hold = null; st.x = lerp(st.x, fig.x0, s);
          st.walking = s > 0 && s < 1 ? 1 : 0;
        }
        break;
      }
      case "garland": {
        const tf = bt.obj != null ? figOf(P, bt.obj) : null;
        const stand = tf ? (fig.x0 < tf.x0 ? tf.x0 - 100 : tf.x0 + 100) : st.x;
        const pw = clamp01(p / 0.4);
        st.x = lerp(st.x, stand, easeInOut(pw));
        st.walking = pw > 0 && pw < 1 ? 1 : 0;
        const q = clamp01((p - 0.4) / 0.6);
        st.hold = q < 0.55 ? "garland" : null;
        mixPose(st, POSE.hold, easeInOut(clamp01(q / 0.3)));
        mixPose(st, POSE.place, easeInOut(clamp01((q - 0.25) / 0.3)));
        if (q >= 0.55) { mixPose(st, POSE.down, easeInOut(clamp01((q - 0.55) / 0.3))); st.hearts = 1; }
        st.placeP = clamp01((q - 0.52) / 0.2);
        st.face = "joy"; st.dip = 0.3 * easeInOut(clamp01((q - 0.5) / 0.3));
        break;
      }
      case "union": st.hearts = 1; st.face = "joy"; st.sparkle = 1; break;
      case "pray": {
        mixPose(st, POSE.namaste, e); st.dip = 0.85 * e; st.face = "joy";
        if (/kneel/i.test(bt.text || "")) st.kneel = 0.85 * e;
        break;
      }
      case "speak": {
        mixPose(st, POSE.speak, easeInOut(clamp01(p * 3)));
        st.aR += 0.18 * Math.sin(T * 5 + fig.phase); st.speak = 1;
        break;
      }
      case "cheer": {
        mixPose(st, POSE.cheer, easeInOut(clamp01(p * 3)));
        st.jump = Math.abs(Math.sin(T * 6.5 + fig.phase + fig.gi * 0.7)) * 16; st.face = "joy"; st.sparkle = 1;
        break;
      }
      case "sad": mixPose(st, POSE.down, e); st.dip = e; st.face = "sad"; st.tears = 1; break;
      case "watch": {
        st.face = "awe"; st.lean = -dir * 0.05 * Math.sin(T * 1.3 + fig.phase);
        mixPose(st, POSE.awe, easeInOut(clamp01(p * 2)) * (fig.back ? 0.0 : 0.55));
        break;
      }
      case "sit": st.kneel = 0.6 * e; break;
      case "fight": {
        const tf = bt.obj != null ? figOf(P, bt.obj) : null;
        if (tf) { const g = tf.x0 + (fig.x0 < tf.x0 ? -85 : 85); st.x = lerp(st.x, g, easeInOut(clamp01(p / 0.3))); }
        st.hold = "sword"; st.face = fig.role === "villain" ? "angry" : "strain";
        const a = 1.0 + 1.0 * Math.max(0, Math.sin(T * 7 + fig.phase));
        mixPose(st, POSE.hold, 0.7); st.aR = a; st.eR = 0.3; st.swordA = a; st.sparkle = 1;
        break;
      }
      default: break;
    }
  }
  function standAt0(px, curX, off = 105) { return px + (curX < px ? -off : off); }

  function figureStates(P, b, bodySec, T, tScene) {
    const sts = P.figs.map((fig) => {
      const st = baseState(fig, tScene);
      for (const bt of P.beats) {
        if (!bt.subs.includes(fig.ai) || bt.kind === "show" || bt.kind === "break") continue;
        const [f0, f1] = winOf(bt, fig);
        if (b <= f0) break;
        const wsec = (f1 - f0) * bodySec, tb = (b - f0) * bodySec;
        const dk = Math.min(wsec, KIND_DUR[bt.kind] || 99);
        const p = clamp01(tb / Math.max(0.25, dk));
        applyBeat(st, bt, p, tb, fig, P, T);
        if (p < 1) break;
      }
      return st;
    });
    // reactions that depend on other actors/props
    P.figs.forEach((fig, i) => {
      const st = sts[i];
      for (const bt of P.beats) {
        const tb = (b - bt.f0) * bodySec;
        if (tb <= 0) continue;
        if (bt.kind === "garland" && bt.obj === fig.ai) {
          const sf = P.figs.find((f) => f.ai === bt.subs[0]);
          const sSt = sf ? sts[P.figs.indexOf(sf)] : null;
          if (sSt && sSt.placeP > 0) { st.neckGarland = easeOutBack(sSt.placeP); st.face = "joy"; st.dip = Math.max(st.dip, 0.35 * sSt.placeP); st.hearts = 1; }
        }
        if (bt.kind === "break" && bt.prop != null && st.hold === P.props[bt.prop].kind) {
          st.brokenP = clamp01(tb / 1.1);
          mixPose(st, POSE.awe, easeInOut(clamp01(tb / 0.25)));
          st.face = "awe"; st.lean = (fig.x0 < 640 ? -1 : 1) * 0.16 * Math.min(1, tb / 0.3); st.shake = 0; st.sweat = 0; st.bend = 0;
        }
      }
    });
    return sts;
  }

  /* ================================================================== drawing: characters */
  /* ================================================================== carried items & body extras */
  function drawHeldItem(kind, T, ph) {
    ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
    const shaft = (top, bot, w, col) => { ctx.strokeStyle = "rgba(0,0,0,0.35)"; ctx.lineWidth = w + 2; ctx.beginPath(); ctx.moveTo(0, bot); ctx.lineTo(0, top); ctx.stroke(); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(0, bot); ctx.lineTo(0, top); ctx.stroke(); };
    const GOLD = "#e0aa2c", WOOD = "#8a5a2b";
    switch (kind) {
      case "trident": {
        shaft(-150, 60, 5, GOLD);
        ctx.strokeStyle = GOLD; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(-17, -176); ctx.quadraticCurveTo(-17, -148, 0, -148); ctx.quadraticCurveTo(17, -148, 17, -176); ctx.stroke();
        ctx.fillStyle = "#f1f3f5";
        for (const x of [-17, 0, 17]) { const t = x === 0 ? -198 : -192; ctx.beginPath(); ctx.moveTo(x - 5, x === 0 ? -170 : -174); ctx.lineTo(x, t); ctx.lineTo(x + 5, x === 0 ? -170 : -174); ctx.closePath(); ctx.fill(); }
        ctx.beginPath(); ctx.moveTo(0, -150); ctx.lineTo(0, -172); ctx.strokeStyle = GOLD; ctx.lineWidth = 5; ctx.stroke();
        ctx.fillStyle = "#c92a2a"; ctx.beginPath(); ctx.arc(0, -140, 4.5, 0, TAU); ctx.fill();
        break;
      }
      case "staff": shaft(-135, 60, 5, WOOD); ctx.fillStyle = "#c9962b"; ctx.beginPath(); ctx.arc(0, -138, 6.5, 0, TAU); ctx.fill(); break;
      case "wand": ctx.rotate(0.5); shaft(-62, 14, 4, "#3a2a1a"); sparkle(0, -68, 10 + Math.sin(T * 5 + ph) * 2, 0.95); break;
      case "mace": shaft(-70, 50, 7, WOOD); ctx.fillStyle = "#adb5bd"; ctx.beginPath(); ctx.arc(0, -90, 19, 0, TAU); ctx.fill(); ctx.fillStyle = "#868e96";
        for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; ctx.beginPath(); ctx.moveTo(Math.cos(a - 0.2) * 17, -90 + Math.sin(a - 0.2) * 17); ctx.lineTo(Math.cos(a) * 28, -90 + Math.sin(a) * 28); ctx.lineTo(Math.cos(a + 0.2) * 17, -90 + Math.sin(a + 0.2) * 17); ctx.fill(); }
        ctx.fillStyle = "rgba(255,255,255,0.45)"; ctx.beginPath(); ctx.arc(-6, -96, 6, 0, TAU); ctx.fill(); break;
      case "flute": ctx.rotate(-1.1); ctx.translate(0, -10); shaft(0, 0, 0.1, WOOD); ctx.strokeStyle = "#a8742a"; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(-42, 0); ctx.lineTo(42, 0); ctx.stroke();
        ctx.fillStyle = "#3a2410"; for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(-18 + i * 11, 0, 1.8, 0, TAU); ctx.fill(); } break;
      case "spear": shaft(-150, 60, 4.5, WOOD); ctx.fillStyle = "#dfe3e7"; ctx.beginPath(); ctx.moveTo(0, -192); ctx.quadraticCurveTo(11, -166, 0, -150); ctx.quadraticCurveTo(-11, -166, 0, -192); ctx.fill(); ctx.fillStyle = "#c92a2a"; ctx.fillRect(-6, -146, 12, 6); break;
      case "shield": { const g = ctx.createRadialGradient(-8, -8, 4, 0, 0, 36); g.addColorStop(0, "#f5d36b"); g.addColorStop(1, "#b0791a"); ctx.translate(20, -4); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 36, 0, TAU); ctx.fill(); ctx.strokeStyle = "#6b4a10"; ctx.lineWidth = 4; ctx.stroke(); ctx.strokeStyle = "#c92a2a"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 22, 0, TAU); ctx.stroke(); ctx.fillStyle = "#6b4a10"; ctx.beginPath(); ctx.arc(0, 0, 7, 0, TAU); ctx.fill(); break; }
      case "lotus": shaft(-14, 40, 3, "#2f9e44"); ctx.translate(0, -22);
        for (const a of [-1.1, -0.55, 0, 0.55, 1.1]) { ctx.save(); ctx.rotate(a); ctx.fillStyle = a === 0 ? "#ff8fb8" : "#ffb3d1"; ctx.beginPath(); ctx.ellipse(0, -13, 6.5, 15, 0, 0, TAU); ctx.fill(); ctx.restore(); }
        ctx.fillStyle = "#ffd43b"; ctx.beginPath(); ctx.arc(0, 0, 4, 0, TAU); ctx.fill(); break;
      case "book": ctx.rotate(-0.35); ctx.fillStyle = "#7a3b1a"; rrect(-17, -42, 34, 46, 4); ctx.fill(); ctx.fillStyle = "#f6ecd2"; rrect(-14, -39, 29, 40, 2); ctx.fill(); ctx.strokeStyle = "#c9962b"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-17, -40); ctx.lineTo(-17, 2); ctx.stroke();
        ctx.strokeStyle = "#8a7a5a"; ctx.lineWidth = 1.4; for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.moveTo(-8, -32 + i * 7); ctx.lineTo(10, -32 + i * 7); ctx.stroke(); } break;
      case "torch": shaft(-40, 24, 6, "#6b3f1d"); glow(0, -62, 54, "#ffa94d", 0.45);
        for (const [c, r] of [["#ff6b1a", 15], ["#ffa62b", 10], ["#fff3a0", 5]]) { ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(Math.sin(T * 9 + ph) * 2, -56, r * 0.72, r * (1.5 + 0.12 * Math.sin(T * 14 + ph)), 0, 0, TAU); ctx.fill(); } break;
      case "umbrella": shaft(-110, 52, 4, "#4a3a2a"); ctx.fillStyle = "#d6336c"; ctx.beginPath(); ctx.arc(0, -108, 62, Math.PI, TAU); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.45)"; ctx.lineWidth = 2; for (const x of [-34, 0, 34]) { ctx.beginPath(); ctx.moveTo(0, -170); ctx.quadraticCurveTo(x * 0.9, -140, x, -108); ctx.stroke(); } break;
      case "damaru": ctx.rotate(0.6); ctx.translate(0, -26); ctx.fillStyle = "#c9962b"; ctx.beginPath(); ctx.moveTo(-17, -17); ctx.lineTo(17, -17); ctx.lineTo(3, 0); ctx.lineTo(17, 17); ctx.lineTo(-17, 17); ctx.lineTo(-3, 0); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "#7a1230"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-3, 0); ctx.quadraticCurveTo(-30, 8, -24, 22 + Math.sin(T * 9) * 3); ctx.stroke(); break;
      case "discus": { ctx.translate(0, -34); glow(0, 0, 50, "#ffe066", 0.4); ctx.rotate(T * 5 + ph); ctx.strokeStyle = "#ffd43b"; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(0, 0, 22, 0, TAU); ctx.stroke();
        ctx.fillStyle = "#ffe066"; for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; ctx.beginPath(); ctx.moveTo(Math.cos(a - 0.12) * 22, Math.sin(a - 0.12) * 22); ctx.lineTo(Math.cos(a) * 31, Math.sin(a) * 31); ctx.lineTo(Math.cos(a + 0.12) * 22, Math.sin(a + 0.12) * 22); ctx.fill(); }
        ctx.beginPath(); ctx.arc(0, 0, 5, 0, TAU); ctx.fill(); break; }
      case "conch": ctx.rotate(-0.6); ctx.translate(0, -14); ctx.fillStyle = "#fdeedd"; ctx.beginPath(); ctx.ellipse(0, 0, 15, 22, 0, 0, TAU); ctx.fill(); ctx.strokeStyle = "#e4a98a"; ctx.lineWidth = 2;
        for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(0, -8 + i * 6, 12 - i * 2, 0.2, Math.PI - 0.2); ctx.stroke(); } ctx.fillStyle = "#fdeedd"; ctx.beginPath(); ctx.moveTo(-5, -20); ctx.lineTo(0, -34); ctx.lineTo(5, -20); ctx.fill(); break;
      case "sceptre": shaft(-80, 40, 5, GOLD); ctx.fillStyle = "#e03131"; ctx.beginPath(); ctx.arc(0, -88, 9, 0, TAU); ctx.fill(); ctx.strokeStyle = GOLD; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, -88, 12, 0, TAU); ctx.stroke(); break;
      case "pot": ctx.translate(0, -16); ctx.fillStyle = "#b7791f"; ctx.beginPath(); ctx.arc(0, 0, 17, 0, TAU); ctx.fill(); ctx.fillRect(-7, -24, 14, 10); ctx.fillStyle = "#e0aa2c"; ctx.fillRect(-10, -26, 20, 4);
        ctx.fillStyle = "#2f9e44"; for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 7, -34, 4, 9, s * 0.5, 0, TAU); ctx.fill(); } ctx.fillStyle = "#e8590c"; ctx.beginPath(); ctx.arc(0, -32, 6, 0, TAU); ctx.fill(); break;
      case "axe": shaft(-84, 38, 6, WOOD); ctx.fillStyle = "#ced4da"; ctx.beginPath(); ctx.moveTo(3, -82); ctx.quadraticCurveTo(38, -92, 34, -58); ctx.quadraticCurveTo(18, -66, 3, -58); ctx.closePath(); ctx.fill(); break;
      case "trophy": ctx.translate(0, -28); ctx.fillStyle = "#f2c230"; ctx.beginPath(); ctx.moveTo(-15, -14); ctx.lineTo(15, -14); ctx.quadraticCurveTo(14, 8, 0, 10); ctx.quadraticCurveTo(-14, 8, -15, -14); ctx.fill(); ctx.fillRect(-3, 8, 6, 12); ctx.fillRect(-11, 19, 22, 6); break;
    }
    ctx.restore();
  }
  function drawSnake(shY, hy, col, T, ph) {
    ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
    const body = (c, w, dx = 0, dy = 0) => {
      ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath();
      ctx.moveTo(-19 + dx, shY - 3 + dy); ctx.quadraticCurveTo(-10 + dx, shY + 15 + dy, 4 + dx, shY + 13 + dy); ctx.quadraticCurveTo(21 + dx, shY + 10 + dy, 20 + dx, shY - 4 + dy);
      ctx.quadraticCurveTo(26 + dx, shY - 14 + dy, 30 + dx, shY - 18 + dy); ctx.stroke();
    };
    body("rgba(0,0,0,0.3)", 12, 1, 2); body(col, 9.5); body(mixHex(col, "#ffffff", 0.35), 3.2, 0, -1);
    const hx = 30 + Math.sin(T * 2 + ph) * 1.5, hyy = shY - 22;
    ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(hx, hyy, 7.5, 6, -0.4, 0, TAU); ctx.fill();
    ctx.fillStyle = "#ffe066"; ctx.beginPath(); ctx.arc(hx + 2, hyy - 2, 1.8, 0, TAU); ctx.fill(); ctx.fillStyle = "#111"; ctx.fillRect(hx + 1.6, hyy - 3.6, 0.9, 3.2);
    if (Math.sin(T * 6 + ph) > 0) { ctx.strokeStyle = "#e03131"; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(hx + 6, hyy); ctx.lineTo(hx + 13, hyy + 1); ctx.lineTo(hx + 16, hyy - 2); ctx.moveTo(hx + 13, hyy + 1); ctx.lineTo(hx + 16, hyy + 4); ctx.stroke(); }
    ctx.restore();
  }
  function lowerPattern(kind, x0, x1, y0, y1) {
    const P = { tiger: ["#e8872a", "#1a1208", "stripe"], leopard: ["#e0a93a", "#3a2410", "spot"], cheetah: ["#e8b84a", "#3a2410", "dot"], deer: ["#c58b4e", "#fff3e0", "dot"], zebra: ["#f4f4f4", "#18181b", "stripe"], lion: ["#d9a441", "#b07a22", "plain"], bear: ["#6b4a2a", "#4a3018", "plain"], antelope: ["#c58b4e", "#fff3e0", "dot"], animal: ["#8a5a2b", "#4a3018", "plain"] }[kind] || ["#8a5a2b", "#4a3018", "plain"];
    ctx.fillStyle = P[0]; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.strokeStyle = P[1]; ctx.fillStyle = P[1]; ctx.lineCap = "round";
    if (P[2] === "stripe") { ctx.lineWidth = 3.6; for (let i = 0, x = x0 + 4; x < x1; i++, x += 9) { ctx.beginPath(); ctx.moveTo(x, y0 + (i % 2) * 7); ctx.quadraticCurveTo(x + 6, y0 + 14, x + 1, y0 + 22 + (i % 3) * 7); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x + 3, y0 + 26 + (i % 2) * 6); ctx.lineTo(x + 7, y1 + 6); ctx.stroke(); } }
    else if (P[2] === "spot") { ctx.lineWidth = 2.4; for (let i = 0; i < 18; i++) { const x = x0 + 6 + ((i * 29) % (x1 - x0 - 8)), y = y0 + 4 + ((i * 17) % (y1 - y0)); ctx.beginPath(); ctx.arc(x, y, 3.6, 0.3, TAU - 0.3); ctx.stroke(); } }
    else if (P[2] === "dot") { for (let i = 0; i < 20; i++) { const x = x0 + 5 + ((i * 31) % (x1 - x0 - 6)), y = y0 + 3 + ((i * 19) % (y1 - y0)); ctx.beginPath(); ctx.arc(x, y, 2.4, 0, TAU); ctx.fill(); } }
  }

  function drawBowShape(len, bend, big) {
    const h = len / 2, t = h * 0.3, c = h * 0.62, gx = 0.75 * c - 0.25 * t;
    ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.translate(-gx, 0);
    const limb = () => { ctx.beginPath(); ctx.moveTo(-t, -h); ctx.bezierCurveTo(c, -h * 0.55, c, h * 0.55, -t, h); };
    const pull = bend * h * 0.45;
    // string first (behind the wood)
    ctx.strokeStyle = "rgba(255,255,255,0.85)"; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(-t, -h); ctx.lineTo(-t - pull, 0); ctx.lineTo(-t, h); ctx.stroke();
    ctx.strokeStyle = "#5a3a0c"; ctx.lineWidth = big ? 12 : 9; limb(); ctx.stroke();
    ctx.strokeStyle = "#e0aa2c"; ctx.lineWidth = big ? 7 : 5; limb(); ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.4)"; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(-t + 2, -h + 6); ctx.bezierCurveTo(c - 3, -h * 0.5, c - 3, h * 0.5, -t + 2, h - 6); ctx.stroke();
    ctx.fillStyle = "#7a1230"; ctx.fillRect(gx - 5, -15, 10, 30); ctx.fillStyle = "#e0aa2c"; ctx.fillRect(gx - 5, -15, 10, 3); ctx.fillRect(gx - 5, 12, 10, 3);
    ctx.fillStyle = "#c92a2a"; for (const sy of [-1, 1]) { ctx.beginPath(); ctx.arc(-t, sy * h, 5, 0, TAU); ctx.fill(); }
    if (big) { ctx.fillStyle = "#4cc9f0"; ctx.beginPath(); ctx.arc(gx, 0, 3.5, 0, TAU); ctx.fill(); }
    ctx.restore();
  }
  function drawBowPieces(len, big, fall, rot) {
    const h = len / 2, t = h * 0.3, c = h * 0.62, gx = 0.75 * c - 0.25 * t;
    for (const sy of [-1, 1]) {
      ctx.save(); ctx.translate(-gx * 0.4, sy * 4); ctx.rotate(sy * rot * 0.9); ctx.lineCap = "round";
      const half = () => { ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(c * 0.9, sy * h * 0.15, c * 0.55, sy * h * 0.7, -t, sy * h); };
      ctx.strokeStyle = "#5a3a0c"; ctx.lineWidth = big ? 12 : 9; half(); ctx.stroke();
      ctx.strokeStyle = "#e0aa2c"; ctx.lineWidth = big ? 7 : 5; half(); ctx.stroke();
      ctx.fillStyle = "#fff3bf"; ctx.beginPath(); ctx.moveTo(-4, -sy * 3); ctx.lineTo(3, sy * 1); ctx.lineTo(-2, sy * 7); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.7)"; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(-t, sy * h); ctx.quadraticCurveTo(-t - 14, sy * h * 0.5, -t - 6, sy * h * 0.2 + 10 * fall); ctx.stroke();
      ctx.restore();
    }
  }
  function drawSwordShape(len) {
    ctx.save();
    const g = ctx.createLinearGradient(-6, 0, 6, 0); g.addColorStop(0, "#9aa5b1"); g.addColorStop(0.5, "#f1f3f5"); g.addColorStop(1, "#9aa5b1");
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(-5, -len); ctx.lineTo(0, -len - 12); ctx.lineTo(5, -len); ctx.lineTo(6, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#c9962b"; rrect(-17, 0, 34, 7, 3); ctx.fill();
    ctx.fillStyle = "#6b3f1d"; rrect(-4, 7, 8, 22, 3); ctx.fill();
    ctx.fillStyle = "#c9962b"; ctx.beginPath(); ctx.arc(0, 31, 5, 0, TAU); ctx.fill();
    ctx.restore();
  }
  function drawGarlandRing(rx, ry, pop = 1) {
    const cols = ["#ff9f1c", "#ffd166", "#ff6b9d", "#fff3b0", "#ff9f1c", "#f77f00"];
    ctx.save();
    ctx.strokeStyle = "#2f9e44"; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(0, 0, rx * pop, ry * pop, 0, 0, TAU); ctx.stroke();
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * TAU;
      ctx.fillStyle = cols[i % cols.length];
      ctx.beginPath(); ctx.arc(Math.cos(a) * rx * pop, Math.sin(a) * ry * pop, 6.5 * pop, 0, TAU); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.5)"; ctx.beginPath(); ctx.arc(Math.cos(a) * rx * pop - 1.5, Math.sin(a) * ry * pop - 1.5, 2, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  function face(st, stl, hy, T, fig) {
    const blink = (T + fig.phase) % 3.6 < 0.12;
    const eyeY = hy - 1, ex = 9;
    ctx.save();
    ctx.lineCap = "round";
    const eyes = (ry) => { if (stl.dark) { ctx.fillStyle = "#fff"; for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * ex, eyeY, 5, Math.max(ry, 1) + 1.4, 0, 0, TAU); ctx.fill(); } } ctx.fillStyle = "#1a1a1a"; for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * ex, eyeY, 2.8, ry, 0, 0, TAU); ctx.fill(); } };
    const brows = (inner, y = -9) => { ctx.strokeStyle = stl.hair === "#f3f3f3" ? "#cfcfcf" : "#2a2a2a"; ctx.lineWidth = 2.4; for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * (ex + 6), eyeY + y + inner * 0.2 * -1 + (inner > 0 ? 2 : 0)); ctx.lineTo(s * (ex - 6), eyeY + y + (inner > 0 ? -2 : inner < 0 ? 3 : 0)); ctx.stroke(); } };
    const f = st.speak ? "talk" : st.face;
    if (f === "joy") {
      ctx.strokeStyle = "#1a1a1a"; ctx.lineWidth = 2.6;
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * ex, eyeY + 2, 4, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke(); }
      ctx.fillStyle = "#7a1a1a"; ctx.beginPath(); ctx.arc(0, hy + 9, 8, 0.1, Math.PI - 0.1); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(0, hy + 9, 6.2, 0.2, Math.PI - 0.2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "rgba(255,90,110,0.28)"; for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * 15, hy + 7, 5, 0, TAU); ctx.fill(); }
    } else if (f === "sad") {
      eyes(blink ? 0.6 : 3.2); brows(1);
      ctx.strokeStyle = "#6b2a2a"; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.arc(0, hy + 16, 6, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    } else if (f === "strain") {
      ctx.strokeStyle = "#1a1a1a"; ctx.lineWidth = 3; for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * (ex - 4), eyeY); ctx.lineTo(s * (ex + 4), eyeY + 1); ctx.stroke(); }
      brows(-1, -8);
      ctx.fillStyle = "#fff"; rrect(-8, hy + 7, 16, 8, 3); ctx.fill(); ctx.strokeStyle = "#7a1a1a"; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-4, hy + 7); ctx.lineTo(-4, hy + 15); ctx.moveTo(0, hy + 7); ctx.lineTo(0, hy + 15); ctx.moveTo(4, hy + 7); ctx.lineTo(4, hy + 15); ctx.stroke();
    } else if (f === "awe") {
      ctx.fillStyle = "#fff"; for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * ex, eyeY, 5, 0, TAU); ctx.fill(); ctx.strokeStyle = "#444"; ctx.lineWidth = 1; ctx.stroke(); }
      ctx.fillStyle = "#1a1a1a"; for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * ex, eyeY, 2.4, 0, TAU); ctx.fill(); }
      brows(0, -11);
      ctx.fillStyle = "#6b1a1a"; ctx.beginPath(); ctx.ellipse(0, hy + 12, 4, 5.5, 0, 0, TAU); ctx.fill();
    } else if (f === "angry") {
      eyes(blink ? 0.6 : 2.8); brows(-1, -8);
      ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.moveTo(-8, hy + 10); ctx.lineTo(8, hy + 10); ctx.lineTo(5, hy + 17); ctx.lineTo(-5, hy + 17); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#111"; ctx.fillRect(-1, hy + 10, 2, 7);
    } else if (f === "talk") {
      eyes(blink ? 0.6 : 3.4); brows(0);
      ctx.fillStyle = "#6b1a1a"; ctx.beginPath(); ctx.ellipse(0, hy + 11, 5, 2 + 3.2 * Math.abs(Math.sin(T * 13 + fig.phase)), 0, 0, TAU); ctx.fill();
    } else {
      eyes(blink ? 0.6 : 3.4); brows(0);
      ctx.strokeStyle = "#7a3a2a"; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(0, hy + 8, 6, 0.25, Math.PI - 0.25); ctx.stroke();
    }
    if (stl.ash) { ctx.strokeStyle = "rgba(240,240,235,0.92)"; ctx.lineWidth = 2.6; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(-11, hy - 21 + i * 4.2); ctx.lineTo(11, hy - 21 + i * 4.2); ctx.stroke(); } }
    if (stl.thirdEye) { ctx.fillStyle = "#c92a2a"; ctx.beginPath(); ctx.ellipse(0, hy - 13, 2.1, 5, 0, 0, TAU); ctx.fill(); ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(0, hy - 14, 0.9, 0, TAU); ctx.fill(); }
    if (stl.bindi) { ctx.fillStyle = "#d6336c"; ctx.beginPath(); ctx.arc(0, hy - 10, 2.4, 0, TAU); ctx.fill(); }
    if (stl.tilak) { ctx.strokeStyle = "#e03131"; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(0, hy - 18); ctx.lineTo(0, hy - 9); ctx.stroke(); }
    ctx.restore();
  }

  function armPts(sd, a, e, sx, sy) {
    const U = 31, F = 29;
    const ex = sx + sd * Math.sin(a) * U, ey = sy + Math.cos(a) * U;
    const hx = ex + sd * Math.sin(a + e) * F, hy = ey + Math.cos(a + e) * F;
    return [ex, ey, hx, hy];
  }

  function drawFigure(fig, st, T, big) {
    const stl = fig.style;
    if (st.pop <= 0.02) return null;
    ctx.save();
    ctx.translate(st.x, fig.y0 + st.dy);
    ctx.scale(fig.sc * st.pop, fig.sc * st.pop);
    // aura / halo glow
    if (st.aura > 0.02) glow(0, -110, 150 * st.aura + 20, "#ffd84a", 0.38 * st.aura);
    if (stl.halo) glow(0, -150, 70, "#fff3b0", 0.25);
    ctx.fillStyle = "rgba(0,0,0,0.28)"; ctx.beginPath(); ctx.ellipse(0, 2, 50, 11, 0, 0, TAU); ctx.fill();
    const bob = Math.sin(T * 2.2 + fig.phase) * 1.6 - st.jump;
    ctx.translate(st.shake ? Math.sin(T * 38 + fig.phase) * 2.6 : 0, bob);
    const kneel = st.kneel, legLen = 64 * (1 - 0.4 * kneel), hipY = -legLen;
    const swing = st.walking ? Math.sin(T * 9 + fig.phase) * 0.5 : 0;

    // wings / tail (behind the body)
    if (stl.wings) {
      const fl = Math.sin(T * 3 + fig.phase) * 0.12;
      for (const sd of [-1, 1]) { ctx.save(); ctx.translate(sd * 14, hipY - 90); ctx.rotate(sd * (0.5 + fl)); ctx.fillStyle = "rgba(255,255,255,0.92)"; ctx.strokeStyle = "rgba(160,170,200,0.9)"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(sd * 50, -70, sd * 110, -40, sd * 96, 16); ctx.bezierCurveTo(sd * 70, 4, sd * 40, 12, 0, 6); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.beginPath(); for (let i = 1; i < 4; i++) { ctx.moveTo(sd * 8, 4); ctx.lineTo(sd * (30 + i * 20), -34 + i * 14); } ctx.stroke(); ctx.restore(); }
    }
    if (stl.tail) {
      ctx.strokeStyle = typeof stl.tail === "string" ? stl.tail : stl.skin; ctx.lineWidth = 9; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(-6, hipY - 4);
      ctx.bezierCurveTo(-46, hipY + 6, -70, hipY - 30 + Math.sin(T * 3 + fig.phase) * 8, -52, hipY - 74 + Math.sin(T * 3 + fig.phase) * 6); ctx.stroke();
    }
    // legs
    ctx.lineCap = "round";
    for (const sd of [-1, 1]) {
      const a = swing * sd, fx = sd * 12 + Math.sin(a) * legLen * 0.9, fy = hipY + Math.cos(a) * legLen;
      ctx.strokeStyle = stl.long ? stl.legs : fig.role === "warrior" || fig.role === "villain" ? stl.legs : stl.skin; ctx.lineWidth = 16;
      ctx.beginPath(); ctx.moveTo(sd * 11, hipY + 4); ctx.lineTo(fx, fy - 4); ctx.stroke();
      ctx.fillStyle = stl.shoe; ctx.beginPath(); ctx.ellipse(fx + sd * 3, fy - 2, 13, 7, 0, 0, TAU); ctx.fill();
    }
    // lower garment
    const hemY = stl.long ? -6 : hipY + 38, hw = stl.long ? 40 : 32;
    ctx.fillStyle = stl.lower;
    const lowerPath = () => { ctx.beginPath(); ctx.moveTo(-27, hipY - 8); ctx.lineTo(27, hipY - 8); ctx.lineTo(hw, hemY); ctx.quadraticCurveTo(0, hemY + 8 + (st.walking ? 4 * Math.sin(T * 9) : 0), -hw, hemY); ctx.closePath(); };
    lowerPath(); ctx.fill();
    if (stl.lowerSkin) { ctx.save(); lowerPath(); ctx.clip(); lowerPattern(stl.lowerSkin, -hw, hw, hipY - 8, hemY + 12); ctx.restore(); }
    ctx.strokeStyle = stl.trim; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(hw, hemY); ctx.quadraticCurveTo(0, hemY + 8, -hw, hemY); ctx.stroke();
    ctx.strokeStyle = "rgba(0,0,0,0.12)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, hipY); ctx.lineTo(0, hemY + 4); ctx.stroke();

    // upper body (leans from the hips)
    ctx.save();
    ctx.translate(0, hipY); ctx.rotate(st.lean); ctx.translate(0, -hipY);
    const shY = hipY - 64 + st.dip * 12, hr = 24, hy = shY - 28 + st.dip * 5;
    if (stl.longHair) { ctx.fillStyle = stl.hair; ctx.beginPath(); ctx.ellipse(0, hy + 16, hr + 5, 44, 0, 0, TAU); ctx.fill(); }
    if (stl.cape) {
      const sway = st.walking ? 10 + 6 * Math.sin(T * 9 + fig.phase) : 3 + Math.sin(T * 1.6 + fig.phase) * 2;
      ctx.fillStyle = stl.cape; ctx.beginPath(); ctx.moveTo(-24, shY + 2); ctx.lineTo(24, shY + 2); ctx.quadraticCurveTo(46 + sway, hipY - 20, 38 + sway, hipY + 30); ctx.quadraticCurveTo(0, hipY + 40 + sway * 0.4, -38 - sway, hipY + 30); ctx.quadraticCurveTo(-46 - sway, hipY - 20, -24, shY + 2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "rgba(0,0,0,0.18)"; ctx.beginPath(); ctx.moveTo(0, shY + 4); ctx.quadraticCurveTo(10, hipY, 8, hipY + 34); ctx.lineTo(-8, hipY + 34); ctx.quadraticCurveTo(-10, hipY, 0, shY + 4); ctx.fill();
    }
    // torso
    ctx.fillStyle = stl.top; rrect(-24, shY, 48, 68 - st.dip * 8, 16); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.10)"; rrect(-24, shY, 20, 68 - st.dip * 8, 12); ctx.fill();
    if (stl.sash) { ctx.strokeStyle = stl.trim; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(-20, shY + 6); ctx.lineTo(20, shY + 56); ctx.stroke(); }
    if (stl.armor) {
      ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(-20, shY + 18 + i * 14); ctx.lineTo(20, shY + 18 + i * 14); ctx.stroke(); }
    }
    ctx.fillStyle = stl.trim; ctx.fillRect(-24, hipY - 16, 48, 8);
    ctx.fillStyle = stl.long ? stl.trim : "rgba(0,0,0,0.25)"; ctx.beginPath(); ctx.arc(0, hipY - 12, 4.5, 0, TAU); ctx.fill();
    if (stl.jewel) {
      ctx.strokeStyle = "#ffd43b"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, shY + 2, 17, 0.15, Math.PI - 0.15); ctx.stroke();
      ctx.fillStyle = "#ff595e"; ctx.beginPath(); ctx.arc(0, shY + 19, 4.2, 0, TAU); ctx.fill();
    }
    if (stl.bare) { ctx.strokeStyle = "rgba(0,0,0,0.16)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, shY + 8); ctx.lineTo(0, shY + 38); ctx.stroke(); for (const sd of [-1, 1]) { ctx.beginPath(); ctx.arc(sd * 11, shY + 24, 10, 0.3, Math.PI - 0.3); ctx.stroke(); } }
    if (stl.ash) { ctx.strokeStyle = stl.dark ? "rgba(240,240,235,0.9)" : "rgba(235,235,230,0.95)"; ctx.lineWidth = 3.4; if (stl.bare) for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(-18, shY + 14 + i * 9); ctx.quadraticCurveTo(0, shY + 20 + i * 9, 18, shY + 14 + i * 9); ctx.stroke(); } }
    if (stl.beads) { for (let i = 0; i <= 11; i++) { const k = i / 11, x = (1 - k) * (1 - k) * -17 + k * k * 17, y = (1 - k) * (1 - k) * (shY - 2) + 2 * (1 - k) * k * (shY + 42) + k * k * (shY - 2); ctx.fillStyle = "#6b3a17"; ctx.beginPath(); ctx.arc(x, y + 3, 3.6, 0, TAU); ctx.fill(); ctx.fillStyle = "rgba(255,255,255,0.35)"; ctx.beginPath(); ctx.arc(x - 1, y + 2, 1.2, 0, TAU); ctx.fill(); } }
    // shoulder caps
    ctx.fillStyle = stl.top; for (const sd of [-1, 1]) { ctx.beginPath(); ctx.arc(sd * 26, shY + 10, 11, 0, TAU); ctx.fill(); }
    if (stl.armor || stl.jewel) { ctx.fillStyle = stl.trim; for (const sd of [-1, 1]) { ctx.beginPath(); ctx.arc(sd * 26, shY + 10, 5, 0, TAU); ctx.fill(); } }
    if (stl.scarf) { ctx.strokeStyle = stl.scarf; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(-26, shY + 6); ctx.quadraticCurveTo(0, shY + 16, 26, shY + 6); ctx.stroke(); ctx.beginPath(); ctx.moveTo(14, shY + 12); ctx.quadraticCurveTo(22, shY + 40, 14 + Math.sin(T * 2) * 3, shY + 56); ctx.lineWidth = 10; ctx.stroke(); }
    // neck + head
    ctx.fillStyle = stl.skin; rrect(-7, shY - 9, 14, 14, 4); ctx.fill();
    if (stl.halo) { ctx.strokeStyle = "rgba(255,225,120,0.9)"; ctx.lineWidth = 4; ctx.beginPath(); ctx.ellipse(0, hy - 2, hr + 14, hr + 14, 0, 0, TAU); ctx.stroke(); }
    ctx.fillStyle = stl.skin; ctx.beginPath(); ctx.arc(-hr * 0.92, hy + 2, 5, 0, TAU); ctx.arc(hr * 0.92, hy + 2, 5, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, hy, hr * 0.92, hr, 0, 0, TAU); ctx.fill();
    // hair
    ctx.fillStyle = stl.hair;
    const bald = stl.hairStyle === "bald";
    if (!bald) { ctx.beginPath(); ctx.ellipse(0, hy - 4, hr * 0.97, hr * 0.88, 0, Math.PI, TAU); ctx.fill(); }
    if (!stl.longHair && !bald) { ctx.beginPath(); ctx.ellipse(-hr * 0.8, hy - 2, 5, 9, 0, 0, TAU); ctx.ellipse(hr * 0.8, hy - 2, 5, 9, 0, 0, TAU); ctx.fill(); }
    if (stl.hairStyle === "matted") {
      ctx.beginPath(); ctx.ellipse(0, hy - hr - 6, 15, 12, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = stl.hair; ctx.lineWidth = 7;
      for (const sd of [-1, 1]) for (let j = 0; j < 2; j++) { ctx.beginPath(); ctx.moveTo(sd * (hr * 0.8 + j * 3), hy - 8); ctx.bezierCurveTo(sd * (hr + 10 + j * 8), hy + 4, sd * (hr + 2 + j * 10), hy + 30, sd * (hr + 12 + j * 7), hy + 56 + j * 6); ctx.stroke(); }
      ctx.strokeStyle = "rgba(255,255,255,0.14)"; ctx.lineWidth = 1.6; for (let j = 0; j < 3; j++) { ctx.beginPath(); ctx.arc(0, hy - hr - 6, 5 + j * 3.5, 0.2 + j, 3.4 + j); ctx.stroke(); }
    }
    if (stl.hairStyle === "bun") { ctx.beginPath(); ctx.arc(0, hy - hr - 5, 10, 0, TAU); ctx.fill(); }
    if (stl.hairStyle === "curly" && !bald) { for (let i = 0; i < 9; i++) { const a = Math.PI + (i / 8) * Math.PI; ctx.beginPath(); ctx.arc(Math.cos(a) * hr * 0.95, hy - 4 + Math.sin(a) * hr * 0.9, 7, 0, TAU); ctx.fill(); } }
    if (stl.hairStyle === "bald") { ctx.fillStyle = "rgba(255,255,255,0.12)"; ctx.beginPath(); ctx.ellipse(-6, hy - 12, 8, 5, -0.5, 0, TAU); ctx.fill(); ctx.fillStyle = stl.skin; ctx.beginPath(); ctx.ellipse(0, hy - hr - 2, 5.5, 6, 0, 0, TAU); ctx.fill(); }
    if (stl.mustache) { ctx.strokeStyle = stl.beardColor || stl.hair; ctx.lineWidth = 3.4; ctx.lineCap = "round"; for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(0, hy + 5); ctx.quadraticCurveTo(sd * 8, hy + 3, sd * 14, hy + 8); ctx.stroke(); } }
    if (stl.beard) {
      ctx.fillStyle = stl.beardColor || stl.hair;
      ctx.beginPath(); ctx.moveTo(-hr * 0.82, hy + 2); ctx.quadraticCurveTo(-hr * 0.7, hy + hr + (stl.beardLong ? 38 : 26), 0, hy + hr + (stl.beardLong ? 50 : 32));
      ctx.quadraticCurveTo(hr * 0.7, hy + hr + (stl.beardLong ? 38 : 26), hr * 0.82, hy + 2); ctx.quadraticCurveTo(0, hy + 12, -hr * 0.82, hy + 2); ctx.fill();
    }
    // headwear
    const hat = stl.head;
    if (hat === "crown" || hat === "crown_s") {
      const s = hat === "crown" ? 1 : 0.8, by = hy - hr + 4;
      ctx.fillStyle = stl.headColor || "#f5c542"; ctx.beginPath();
      ctx.moveTo(-19 * s, by + 4); ctx.lineTo(-19 * s, by - 16 * s); ctx.lineTo(-10 * s, by - 5 * s); ctx.lineTo(0, by - 24 * s); ctx.lineTo(10 * s, by - 5 * s); ctx.lineTo(19 * s, by - 16 * s); ctx.lineTo(19 * s, by + 4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#c9962b"; ctx.fillRect(-19 * s, by - 1, 38 * s, 5);
      ctx.fillStyle = "#e03131"; ctx.beginPath(); ctx.arc(0, by - 6 * s, 3.6 * s, 0, TAU); ctx.fill();
      if (stl.feather) { ctx.strokeStyle = "#2f9e44"; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(4, by - 8); ctx.quadraticCurveTo(14, by - 24, 10, by - 42); ctx.stroke(); ctx.fillStyle = "#12a594"; ctx.beginPath(); ctx.ellipse(10, by - 44, 6, 9, 0.2, 0, TAU); ctx.fill(); ctx.fillStyle = "#1c4fd6"; ctx.beginPath(); ctx.ellipse(10, by - 43, 3.2, 5, 0.2, 0, TAU); ctx.fill(); ctx.fillStyle = "#ffd43b"; ctx.beginPath(); ctx.arc(10, by - 42, 1.6, 0, TAU); ctx.fill(); }
    } else if (hat === "tiara") {
      ctx.strokeStyle = "#f5c542"; ctx.lineWidth = 3.4; ctx.beginPath(); ctx.arc(0, hy - 2, hr * 0.9, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
      ctx.fillStyle = "#e03131"; ctx.beginPath(); ctx.arc(0, hy - hr * 0.9 - 2, 4, 0, TAU); ctx.fill();
    } else if (hat === "helmet") {
      ctx.fillStyle = "#868e96"; ctx.beginPath(); ctx.ellipse(0, hy - 5, hr * 1.04, hr * 0.98, 0, Math.PI, TAU); ctx.fill();
      ctx.fillStyle = "#c92a2a"; ctx.beginPath(); ctx.moveTo(-4, hy - hr - 2); ctx.quadraticCurveTo(0, hy - hr - 26, 14, hy - hr - 4); ctx.lineTo(4, hy - hr + 2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#6c757d"; ctx.fillRect(-2.5, hy - 6, 5, 16);
    } else if (hat === "turban") {
      const c = stl.headColor || "#f1ece0"; ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(0, hy - 9, hr * 1.12, hr * 0.78, 0, Math.PI * 0.95, TAU * 1.03); ctx.fill(); ctx.beginPath(); ctx.ellipse(0, hy - hr + 2, 15, 13, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.2)"; ctx.lineWidth = 2; for (let j = 0; j < 3; j++) { ctx.beginPath(); ctx.moveTo(-hr * 1.05, hy - 4 - j * 5); ctx.quadraticCurveTo(0, hy - 14 - j * 5, hr * 1.05, hy - 3 - j * 5); ctx.stroke(); }
      ctx.fillStyle = "#e03131"; ctx.beginPath(); ctx.arc(0, hy - 14, 4, 0, TAU); ctx.fill();
    } else if (hat === "hat") {
      const c = stl.headColor || (stl.hatPointed ? "#3b3f9e" : "#6b4a2a"); ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(0, hy - hr + 7, hr * 1.5, 6, 0, 0, TAU); ctx.fill();
      if (stl.hatPointed) { ctx.beginPath(); ctx.moveTo(-hr * 0.8, hy - hr + 7); ctx.quadraticCurveTo(-2, hy - hr - 20, 14, hy - hr - 52); ctx.quadraticCurveTo(10, hy - hr - 20, hr * 0.8, hy - hr + 7); ctx.closePath(); ctx.fill(); ctx.fillStyle = "#ffd43b"; ctx.fillRect(-hr * 0.78, hy - hr + 1, hr * 1.56, 5); sparkle(-6, hy - hr - 12, 5, 0.9); } else { rrect(-hr * 0.75, hy - hr - 20, hr * 1.5, 28, 6); ctx.fill(); } ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.fillRect(-hr * 0.75, hy - hr + 2, hr * 1.5, 5);
    } else if (hat === "cap") {
      const c = stl.headColor || "#c92a2a"; ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(0, hy - 5, hr * 1.02, hr * 0.92, 0, Math.PI, TAU); ctx.fill(); ctx.beginPath(); ctx.ellipse(hr * 0.5, hy - 6, hr * 0.8, 4.5, 0, 0, TAU); ctx.fill();
    } else if (hat === "hood" || hat === "veil") {
      const c = stl.headColor || (hat === "veil" ? "#e84a8a" : "#4a4f57"); ctx.globalAlpha = hat === "veil" ? 0.85 : 1; ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(-hr * 1.15, hy + 30); ctx.quadraticCurveTo(-hr * 1.3, hy - hr * 1.25, 0, hy - hr * 1.15); ctx.quadraticCurveTo(hr * 1.3, hy - hr * 1.25, hr * 1.15, hy + 30); ctx.quadraticCurveTo(hr * 0.95, hy + 4, hr * 0.7, hy - 2); ctx.quadraticCurveTo(0, hy - hr + 4, -hr * 0.7, hy - 2); ctx.quadraticCurveTo(-hr * 0.95, hy + 4, -hr * 1.15, hy + 30); ctx.fill(); ctx.globalAlpha = 1;
    } else if (hat === "headband") {
      ctx.strokeStyle = stl.headColor || "#d6333c"; ctx.lineWidth = 5; ctx.beginPath(); ctx.ellipse(0, hy - 10, hr * 0.97, hr * 0.28, 0, Math.PI, TAU); ctx.stroke();
    } else if (hat === "topknot") {
      ctx.fillStyle = stl.hair; ctx.beginPath(); ctx.arc(0, hy - hr - 5, 9, 0, TAU); ctx.fill();
    } else if (hat === "horns") {
      ctx.fillStyle = "#f1e5c9";
      for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sd * 10, hy - hr + 5); ctx.quadraticCurveTo(sd * 24, hy - hr - 12, sd * 17, hy - hr - 28); ctx.quadraticCurveTo(sd * 17, hy - hr - 8, sd * 4, hy - hr + 9); ctx.closePath(); ctx.fill(); }
    }
    if (stl.crescent) { ctx.save(); ctx.translate(-9, hy - hr - 9); ctx.rotate(-0.5); ctx.fillStyle = "#f4f1e0"; ctx.beginPath(); ctx.arc(0, 0, 9, -2.0, 2.0, false); ctx.arc(4.2, 0, 7.2, 2.0, -2.0, true); ctx.closePath(); ctx.fill(); ctx.restore(); }
    if (stl.earrings) { ctx.fillStyle = "#ffd43b"; for (const sd of [-1, 1]) { ctx.beginPath(); ctx.arc(sd * hr * 0.96, hy + 10, 3.4, 0, TAU); ctx.fill(); ctx.fillRect(sd * hr * 0.96 - 1, hy + 11, 2, 7); } }
    face(st, stl, hy, T, fig);
    if (stl.glasses) { ctx.strokeStyle = "#222"; ctx.lineWidth = 2; for (const s2 of [-1, 1]) { ctx.beginPath(); ctx.arc(s2 * 9, hy - 1, 7.4, 0, TAU); ctx.stroke(); } ctx.beginPath(); ctx.moveTo(-2, hy - 2); ctx.lineTo(2, hy - 2); ctx.stroke(); }
    if (stl.snake) drawSnake(shY, hy, stl.snake, T, fig.phase);
    if (st.sweat) {
      ctx.fillStyle = "rgba(160,215,255,0.95)";
      for (let i = 0; i < 2; i++) { const ph = (T * 1.6 + i * 0.5 + fig.phase) % 1; const sx = (i ? 1 : -1) * (hr + 4); ctx.beginPath(); ctx.ellipse(sx, hy - 6 + ph * 22, 3, 4.6, 0, 0, TAU); ctx.fill(); }
    }
    if (st.tears) {
      ctx.fillStyle = "rgba(160,215,255,0.95)";
      for (const sd of [-1, 1]) { const ph = (T * 1.2 + (sd > 0 ? 0.4 : 0)) % 1; ctx.beginPath(); ctx.ellipse(sd * 11, hy + 4 + ph * 18, 2.6, 4, 0, 0, TAU); ctx.fill(); }
    }
    // arms
    const sw = st.walking && !st.hold ? Math.sin(T * 9 + fig.phase) * 0.35 : 0;
    const aL = st.aL + sw, aR = st.aR - sw;
    const [elx, ely, hlx, hly] = armPts(-1, aL, st.eL, -26, shY + 10);
    const [erx, ery, hrx, hry] = armPts(1, aR, st.eR, 26, shY + 10);
    const arm = (sx, sy, ex, ey, hx, hy2) => {
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.strokeStyle = stl.top; ctx.lineWidth = 14; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.strokeStyle = stl.skin; ctx.lineWidth = 11; ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(hx, hy2); ctx.stroke();
      ctx.strokeStyle = stl.trim; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(ex + (hx - ex) * 0.55 - 5, ey + (hy2 - ey) * 0.55); ctx.lineTo(ex + (hx - ex) * 0.55 + 5, ey + (hy2 - ey) * 0.55); ctx.stroke();
      if (stl.bangles) { ctx.strokeStyle = "#ffd43b"; ctx.lineWidth = 2.6; for (const k of [0.7, 0.8]) { const bx = ex + (hx - ex) * k, by2 = ey + (hy2 - ey) * k; ctx.beginPath(); ctx.arc(bx, by2, 6.4, 0, TAU); ctx.stroke(); } }
      ctx.fillStyle = stl.skin; ctx.beginPath(); ctx.arc(hx, hy2, 7, 0, TAU); ctx.fill();
    };
    arm(-26, shY + 10, elx, ely, hlx, hly);
    arm(26, shY + 10, erx, ery, hrx, hry);
    // garland on neck
    if (st.neckGarland > 0.02) {
      const cols = ["#ff9f1c", "#ffd166", "#ff6b9d", "#fff3b0"], g = clamp01(st.neckGarland);
      ctx.strokeStyle = "#2f9e44"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-20, shY - 2); ctx.quadraticCurveTo(0, shY + 62 * g, 20, shY - 2); ctx.stroke();
      for (let i = 0; i <= 12; i++) {
        const k = i / 12, x = (1 - k) * (1 - k) * -20 + 2 * (1 - k) * k * 0 + k * k * 20, y = (1 - k) * (1 - k) * (shY - 2) + 2 * (1 - k) * k * (shY + 62 * g) + k * k * (shY - 2);
        ctx.fillStyle = cols[i % 4]; ctx.beginPath(); ctx.arc(x, y + 6 * g, 6.2 * g, 0, TAU); ctx.fill();
      }
    }
    // carried item from the script (trident, staff, flute, lotus ...)
    if (stl.held && !st.hold) {
      ctx.save(); ctx.translate(hrx, hry); ctx.rotate(-0.1);
      drawHeldItem(stl.held, T, fig.phase);
      ctx.restore();
      ctx.fillStyle = stl.skin; ctx.beginPath(); ctx.arc(hrx, hry, 7.5, 0, TAU); ctx.fill();
    }
    // held prop
    let handMid = { x: (hlx + hrx) / 2, y: (hly + hry) / 2 };
    if (st.hold) {
      ctx.save();
      ctx.translate(handMid.x, handMid.y);
      if (st.hold === "bow") {
        const long = big ? 150 : 110;
        ctx.translate(0, -st.liftP * 20);
        ctx.rotate(-st.liftP * Math.PI / 2 + 0.05);
        if (st.brokenP > 0.001) {
          const f = easeOutCubic(st.brokenP);
          ctx.translate(0, f * 70); drawBowPieces(long, big, f, f * 1.2);
        } else drawBowShape(long, st.bend, big);
      } else if (st.hold === "sword") {
        ctx.translate(14, -6); ctx.rotate(0.6 + st.swordA * 0.5); drawSwordShape(70);
      } else if (st.hold === "garland") {
        ctx.translate(0, -4); drawGarlandRing(30, 22, 1);
      } else if (st.hold === "arrow") {
        ctx.rotate(-1.2); ctx.strokeStyle = "#8a5a2b"; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-50, 0); ctx.lineTo(50, 0); ctx.stroke();
        ctx.fillStyle = "#adb5bd"; ctx.beginPath(); ctx.moveTo(50, -7); ctx.lineTo(66, 0); ctx.lineTo(50, 7); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore(); // lean
    ctx.restore(); // figure
    const sc = fig.sc * st.pop;
    return {
      headX: st.x, headY: fig.y0 + st.dy + (bob + hipY - 64 - 28 - 24 + st.dip * 17) * sc - 6, hand: handMid,
      x: st.x, top: fig.y0 + st.dy + (bob + hipY - 64 - 70) * sc,
    };
  }

  /* ================================================================== drawing: props at rest */
  function drawRestProp(pr, T, glowK, brokenTb) {
    const x = pr.x;
    ctx.save();
    switch (pr.kind) {
      case "bow": {
        ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.beginPath(); ctx.ellipse(x, GROUND + 4, 74, 12, 0, 0, TAU); ctx.fill();
        const g = ctx.createLinearGradient(0, GROUND - 60, 0, GROUND); g.addColorStop(0, "#d9d2c3"); g.addColorStop(1, "#9c9482");
        ctx.fillStyle = g; rrect(x - 46, GROUND - 60, 92, 60, 6); ctx.fill();
        ctx.fillStyle = "#c9962b"; ctx.fillRect(x - 50, GROUND - 66, 100, 9); ctx.fillRect(x - 50, GROUND - 6, 100, 7);
        if (glowK > 0) glow(x, GROUND - 150, 140, "#ffd84a", 0.35 * glowK * (0.8 + 0.2 * Math.sin(T * 4)));
        ctx.translate(x, GROUND - 150);
        if (brokenTb > 0) {
          const f = easeOutCubic(clamp01(brokenTb / 1.1));
          ctx.translate(0, f * 70); drawBowPieces(150, true, f, f * 1.3);
        } else { ctx.rotate(-0.06 + 0.02 * Math.sin(T * 1.5)); drawBowShape(150, 0, true); }
        break;
      }
      case "sword": {
        ctx.fillStyle = "#8d8a80"; ctx.beginPath(); ctx.ellipse(x, GROUND, 38, 12, 0, 0, TAU); ctx.fill();
        ctx.translate(x, GROUND - 6); drawSwordShape(110);
        break;
      }
      case "arrow": {
        ctx.translate(x, GROUND + 2); ctx.rotate(-0.25);
        ctx.strokeStyle = "#8a5a2b"; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -120); ctx.stroke();
        ctx.fillStyle = "#adb5bd"; ctx.beginPath(); ctx.moveTo(-7, -118); ctx.lineTo(0, -138); ctx.lineTo(7, -118); ctx.closePath(); ctx.fill();
        ctx.fillStyle = "#e03131"; ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(-9, 12); ctx.lineTo(0, 6); ctx.lineTo(9, 12); ctx.closePath(); ctx.fill();
        break;
      }
      case "garland": {
        ctx.fillStyle = "#8a5a2b"; rrect(x - 50, GROUND - 56, 100, 8, 3); ctx.fill(); ctx.fillRect(x - 40, GROUND - 48, 8, 48); ctx.fillRect(x + 32, GROUND - 48, 8, 48);
        ctx.translate(x, GROUND - 64); ctx.scale(1, 0.38); drawGarlandRing(40, 40, 1);
        break;
      }
      case "fire": {
        ctx.fillStyle = "#5a3a1a"; rrect(x - 30, GROUND - 40, 60, 40, 6); ctx.fill();
        ctx.fillStyle = "#c9962b"; ctx.fillRect(x - 34, GROUND - 46, 68, 8);
        glow(x, GROUND - 90, 110, "#ff9f1c", 0.4 + 0.1 * Math.sin(T * 9));
        for (let i = 0; i < 4; i++) {
          const k = i / 3, h = 60 + 18 * Math.sin(T * 8 + i * 1.7), w = 22 - i * 3;
          ctx.fillStyle = ["#e8590c", "#ff922b", "#ffd43b", "#fff3bf"][i];
          ctx.beginPath(); ctx.moveTo(x - w, GROUND - 46); ctx.quadraticCurveTo(x - w * 0.4 + 4 * Math.sin(T * 10 + i), GROUND - 46 - h * 0.6, x + 3 * Math.sin(T * 7 + i), GROUND - 46 - h * (1 - k * 0.25)); ctx.quadraticCurveTo(x + w * 0.4, GROUND - 46 - h * 0.5, x + w, GROUND - 46); ctx.closePath(); ctx.fill();
        }
        break;
      }
      case "lamp": {
        ctx.fillStyle = "#b9722d"; ctx.beginPath(); ctx.ellipse(x, GROUND - 6, 26, 9, 0, 0, Math.PI); ctx.fill();
        glow(x, GROUND - 24, 60, "#ffd43b", 0.45 + 0.1 * Math.sin(T * 8));
        ctx.fillStyle = "#ffa94d"; ctx.beginPath(); ctx.moveTo(x - 6, GROUND - 12); ctx.quadraticCurveTo(x, GROUND - 40 + 3 * Math.sin(T * 9), x + 6, GROUND - 12); ctx.closePath(); ctx.fill();
        break;
      }
      case "flag": {
        ctx.fillStyle = "#6b4a2a"; ctx.fillRect(x - 3, GROUND - 230, 6, 232);
        ctx.fillStyle = "#e8590c"; ctx.beginPath(); ctx.moveTo(x + 3, GROUND - 228);
        for (let i = 0; i <= 8; i++) ctx.lineTo(x + 3 + i * 10, GROUND - 228 + 6 * Math.sin(T * 4 + i * 0.7));
        for (let i = 8; i >= 0; i--) ctx.lineTo(x + 3 + i * 10, GROUND - 188 + 6 * Math.sin(T * 4 + i * 0.7));
        ctx.closePath(); ctx.fill();
        break;
      }
      case "book": {
        ctx.fillStyle = "#8a5a2b"; rrect(x - 30, GROUND - 60, 60, 10, 3); ctx.fill(); ctx.fillRect(x - 6, GROUND - 52, 12, 52);
        ctx.fillStyle = "#fff3d6"; ctx.beginPath(); ctx.moveTo(x - 40, GROUND - 62); ctx.lineTo(x, GROUND - 76); ctx.lineTo(x + 40, GROUND - 62); ctx.lineTo(x, GROUND - 56); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "#c9a45c"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, GROUND - 76); ctx.lineTo(x, GROUND - 56); ctx.stroke();
        break;
      }
      case "treasure": {
        ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.beginPath(); ctx.ellipse(x, GROUND + 3, 60, 10, 0, 0, TAU); ctx.fill();
        glow(x, GROUND - 50, 90, "#ffd43b", 0.3 + 0.08 * Math.sin(T * 3));
        ctx.fillStyle = "#8a5a2b"; rrect(x - 48, GROUND - 50, 96, 50, 6); ctx.fill();
        ctx.fillStyle = "#c9962b"; ctx.fillRect(x - 48, GROUND - 30, 96, 6); ctx.fillRect(x - 6, GROUND - 40, 12, 18);
        ctx.fillStyle = "#ffd43b"; for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.arc(x - 36 + i * 12, GROUND - 52 + (i % 2) * 4, 7, 0, TAU); ctx.fill(); }
        break;
      }
      case "staff": {
        ctx.translate(x, GROUND); ctx.rotate(0.12);
        ctx.strokeStyle = "#7a4a22"; ctx.lineWidth = 8; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -190); ctx.stroke();
        ctx.fillStyle = "#4cc9f0"; ctx.beginPath(); ctx.arc(0, -196, 10, 0, TAU); ctx.fill();
        break;
      }
      case "crown": {
        glow(x, GROUND - 90, 80, "#ffd84a", 0.35);
        ctx.translate(x, GROUND - 90 + 5 * Math.sin(T * 2));
        ctx.fillStyle = "#f5c542"; ctx.beginPath(); ctx.moveTo(-30, 14); ctx.lineTo(-30, -24); ctx.lineTo(-15, -6); ctx.lineTo(0, -34); ctx.lineTo(15, -6); ctx.lineTo(30, -24); ctx.lineTo(30, 14); ctx.closePath(); ctx.fill();
        ctx.fillStyle = "#e03131"; ctx.beginPath(); ctx.arc(0, -4, 5, 0, TAU); ctx.fill();
        break;
      }
      default: break;
    }
    ctx.restore();
  }

  /* ================================================================== drawing: effects */
  function heart(x, y, s, a) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.globalAlpha *= a;
    ctx.fillStyle = "#ff4d6d"; ctx.beginPath();
    ctx.moveTo(0, 6); ctx.bezierCurveTo(-14, -6, -8, -16, 0, -8); ctx.bezierCurveTo(8, -16, 14, -6, 0, 6); ctx.fill();
    ctx.restore();
  }
  function sparkle(x, y, s, a) {
    ctx.save(); ctx.translate(x, y); ctx.globalAlpha *= a; ctx.fillStyle = "#fff6c2";
    ctx.beginPath(); ctx.moveTo(0, -s); ctx.quadraticCurveTo(s * 0.18, -s * 0.18, s, 0); ctx.quadraticCurveTo(s * 0.18, s * 0.18, 0, s); ctx.quadraticCurveTo(-s * 0.18, s * 0.18, -s, 0); ctx.quadraticCurveTo(-s * 0.18, -s * 0.18, 0, -s); ctx.fill();
    ctx.restore();
  }
  function bubble(x, y, T, mode) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "rgba(255,255,255,0.96)"; ctx.strokeStyle = "rgba(0,0,0,0.25)"; ctx.lineWidth = 2;
    rrect(-38, -50, 76, 44, 16); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-8, -7); ctx.lineTo(0, 6); ctx.lineTo(8, -7); ctx.closePath(); ctx.fillStyle = "rgba(255,255,255,0.96)"; ctx.fill();
    ctx.fillStyle = "#334155";
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(-17 + i * 17, -28 + 4 * Math.sin(T * 7 + i * 0.9), 5, 0, TAU); ctx.fill(); }
    ctx.restore();
  }
  function comicText(txt, x, y, k, T) {
    if (k <= 0) return;
    ctx.save();
    ctx.translate(x, y); ctx.rotate(-0.1); const s = easeOutBack(clamp01(k * 3)) * (1 + 0.04 * Math.sin(T * 20));
    ctx.scale(s, s);
    ctx.font = `900 76px ${SANS}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.lineJoin = "round"; ctx.lineWidth = 14; ctx.strokeStyle = "#7a0c0c"; ctx.strokeText(txt, 0, 0);
    ctx.lineWidth = 6; ctx.strokeStyle = "#fff"; ctx.strokeText(txt, 0, 0);
    ctx.fillStyle = "#ffd43b"; ctx.fillText(txt, 0, 0);
    ctx.restore();
  }

  /* ================================================================== drawing: settings */
  function skyFill(top, mid, bot) {
    const g = ctx.createLinearGradient(0, 0, 0, GROUND); g.addColorStop(0, top); g.addColorStop(0.6, mid); g.addColorStop(1, bot);
    ctx.fillStyle = g; ctx.fillRect(0, 0, LW, GROUND + 2);
  }
  function groundFill(a, b) {
    const g = ctx.createLinearGradient(0, GROUND, 0, LH); g.addColorStop(0, a); g.addColorStop(1, b);
    ctx.fillStyle = g; ctx.fillRect(0, GROUND, LW, LH - GROUND);
  }
  function hills(col, base, amp, f, ph) {
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, GROUND + 2);
    for (let x = 0; x <= LW; x += 16) ctx.lineTo(x, base + amp * Math.sin(x * f + ph) + amp * 0.45 * Math.sin(x * f * 2.3 + ph * 2));
    ctx.lineTo(LW, GROUND + 2); ctx.fill();
  }
  function tree(x, base, s, trunk, leaf, leaf2) {
    ctx.fillStyle = trunk; ctx.beginPath(); ctx.moveTo(x - 9 * s, base); ctx.lineTo(x - 5 * s, base - 120 * s); ctx.lineTo(x + 5 * s, base - 120 * s); ctx.lineTo(x + 9 * s, base); ctx.fill();
    for (const [dx, dy, r, c] of [[0, -150, 58, leaf], [-40, -125, 44, leaf2], [40, -125, 44, leaf2], [0, -185, 42, leaf2]]) {
      ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x + dx * s, base + dy * s, r * s, 0, TAU); ctx.fill();
    }
  }
  function mountain(x, w, h, col, snow) {
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x - w / 2, GROUND); ctx.lineTo(x, GROUND - h); ctx.lineTo(x + w / 2, GROUND); ctx.fill();
    if (snow) { ctx.fillStyle = "#f4f8ff"; ctx.beginPath(); ctx.moveTo(x - w * 0.11, GROUND - h * 0.78); ctx.lineTo(x, GROUND - h); ctx.lineTo(x + w * 0.11, GROUND - h * 0.78); ctx.lineTo(x + w * 0.04, GROUND - h * 0.84); ctx.lineTo(x, GROUND - h * 0.76); ctx.lineTo(x - w * 0.05, GROUND - h * 0.85); ctx.fill(); }
  }
  function hut(x, base, s) {
    ctx.fillStyle = "#c9955a"; ctx.fillRect(x - 40 * s, base - 50 * s, 80 * s, 50 * s);
    ctx.fillStyle = "#8a5a2b"; ctx.beginPath(); ctx.moveTo(x - 54 * s, base - 48 * s); ctx.lineTo(x, base - 100 * s); ctx.lineTo(x + 54 * s, base - 48 * s); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#5a3a1a"; rrect(x - 11 * s, base - 34 * s, 22 * s, 34 * s, 4 * s); ctx.fill();
  }
  function column(x, w, top, T) {
    const g = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0); g.addColorStop(0, "#d8c7a0"); g.addColorStop(0.5, "#fff3d2"); g.addColorStop(1, "#cdb98c");
    ctx.fillStyle = g; ctx.fillRect(x - w / 2, top, w, GROUND - top);
    ctx.fillStyle = "#c9962b"; ctx.fillRect(x - w / 2 - 8, top - 14, w + 16, 16); ctx.fillRect(x - w / 2 - 8, GROUND - 14, w + 16, 14);
  }
  function hanging(x, T, len) {
    ctx.strokeStyle = "#c9962b"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, len); ctx.stroke();
    glow(x, len + 12, 62, "#ffcf5a", 0.5 + 0.12 * Math.sin(T * 7 + x));
    ctx.fillStyle = "#c9962b"; ctx.beginPath(); ctx.ellipse(x, len + 6, 15, 8, 0, 0, Math.PI); ctx.fill();
    ctx.fillStyle = "#ffa94d"; ctx.beginPath(); ctx.moveTo(x - 5, len + 4); ctx.quadraticCurveTo(x, len - 16 + 2 * Math.sin(T * 9 + x), x + 5, len + 4); ctx.fill();
  }
  function throne(x) {
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.beginPath(); ctx.ellipse(x, GROUND + 4, 96, 14, 0, 0, TAU); ctx.fill();
    const g = ctx.createLinearGradient(x - 80, 0, x + 80, 0); g.addColorStop(0, "#a8761a"); g.addColorStop(0.5, "#f5c542"); g.addColorStop(1, "#a8761a");
    ctx.fillStyle = g; rrect(x - 78, GROUND - 330, 156, 270, 40); ctx.fill();
    ctx.fillStyle = "#7a1230"; rrect(x - 60, GROUND - 300, 120, 220, 30); ctx.fill();
    ctx.fillStyle = g; rrect(x - 96, GROUND - 120, 192, 36, 10); ctx.fill(); rrect(x - 100, GROUND - 90, 40, 90, 8); ctx.fill(); rrect(x + 60, GROUND - 90, 40, 90, 8); ctx.fill();
    ctx.fillStyle = "#ff595e"; ctx.beginPath(); ctx.arc(x, GROUND - 322, 9, 0, TAU); ctx.fill();
    ctx.fillStyle = "#fff3bf"; for (const dx of [-50, 50]) { ctx.beginPath(); ctx.arc(x + dx, GROUND - 320, 6, 0, TAU); ctx.fill(); }
    ctx.restore();
  }

  function drawSetting(P, T, tScene) {
    const set = P.setting, night = P.night;
    if (set === "hall" || set === "temple") {
      const temple = set === "temple";
      const g = ctx.createLinearGradient(0, 0, 0, GROUND);
      if (temple) { g.addColorStop(0, "#d9c9a3"); g.addColorStop(1, "#f1e4c4"); } else { g.addColorStop(0, "#5a2410"); g.addColorStop(1, "#b9692a"); }
      ctx.fillStyle = g; ctx.fillRect(0, 0, LW, GROUND + 2);
      // arched windows
      for (const wx of [330, 640, 950]) {
        const wg = ctx.createLinearGradient(0, 120, 0, 380); wg.addColorStop(0, night ? "#1b2a5a" : "#7fc6ff"); wg.addColorStop(1, night ? "#33407a" : "#ffe9b8");
        ctx.fillStyle = wg; ctx.beginPath(); ctx.moveTo(wx - 70, 380); ctx.lineTo(wx - 70, 200); ctx.arc(wx, 200, 70, Math.PI, 0); ctx.lineTo(wx + 70, 380); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "#c9962b"; ctx.lineWidth = 8; ctx.stroke();
        ctx.strokeStyle = "rgba(201,150,43,0.8)"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(wx, 130); ctx.lineTo(wx, 380); ctx.stroke();
      }
      if (temple) { glow(640, 300, 220, "#ffd84a", 0.28); ctx.fillStyle = "rgba(201,150,43,0.35)"; ctx.beginPath(); ctx.arc(640, 120, 90, Math.PI, 0); ctx.fill(); }
      [90, 480, 800, 1190].forEach((cx) => column(cx, 60, 60, T));
      ctx.fillStyle = "#c9962b"; ctx.fillRect(0, 40, LW, 22);
      for (let i = 0; i < 16; i++) { ctx.fillStyle = i % 2 ? "#e03131" : "#ff9f1c"; ctx.beginPath(); ctx.moveTo(i * 80 + 4, 62); ctx.lineTo(i * 80 + 40, 62); ctx.lineTo(i * 80 + 22, 92); ctx.closePath(); ctx.fill(); }
      [250, 640, 1030].forEach((hx, i) => hanging(hx, T, 130 + (i % 2) * 20));
      // floor + carpet
      const fg = ctx.createLinearGradient(0, GROUND, 0, LH); fg.addColorStop(0, temple ? "#c9b88d" : "#6b4423"); fg.addColorStop(1, temple ? "#a39168" : "#3d2511");
      ctx.fillStyle = fg; ctx.fillRect(0, GROUND, LW, LH - GROUND);
      ctx.fillStyle = temple ? "#e07a1f" : "#9d1c2b"; ctx.beginPath(); ctx.moveTo(300, GROUND); ctx.lineTo(980, GROUND); ctx.lineTo(1180, LH); ctx.lineTo(100, LH); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "#f5c542"; ctx.lineWidth = 5; ctx.stroke();
      if (P.throneOn || P.props.some((p) => p.kind === "throne")) throne(P.throneOn ? P.throneX : 1085);
      // dust motes
      for (let i = 0; i < 18; i++) { const x = (rnd(i + 70) * LW + T * 8 * (0.5 + rnd(i))) % LW, y = 100 + ((rnd(i + 90) * 380 - T * 6 * (0.5 + rnd(i + 5))) % 380 + 380) % 380; ctx.fillStyle = `rgba(255,236,170,${0.25 + 0.3 * Math.sin(T + i)})`; ctx.beginPath(); ctx.arc(x, y, 2.2, 0, TAU); ctx.fill(); }
    } else if (set === "forest") {
      skyFill(night ? "#0b1d2a" : "#8fd3c0", night ? "#16384a" : "#c9ecd0", night ? "#1f4a52" : "#eaf7d6");
      hills("#4f9a7a", 330, 26, 0.004, 1);
      for (let i = 0; i < 12; i++) tree(40 + i * 110, GROUND - 40 + (i % 3) * 8, 0.62, "#3d5a40", "#2e7d5b", "#3a9a6e");
      for (let i = 0; i < 4; i++) { ctx.fillStyle = `rgba(255,248,200,${0.10 + 0.04 * Math.sin(T * 0.8 + i)})`; ctx.beginPath(); ctx.moveTo(200 + i * 280, 0); ctx.lineTo(300 + i * 280, 0); ctx.lineTo(180 + i * 280 + 120, GROUND); ctx.lineTo(60 + i * 280 + 120, GROUND); ctx.fill(); }
      tree(120, GROUND + 6, 1.15, "#4a3320", "#256b47", "#2f8a5a"); tree(1160, GROUND + 6, 1.2, "#4a3320", "#256b47", "#2f8a5a");
      groundFill("#3f8a4d", "#1f5330");
      if (night) for (let i = 0; i < 20; i++) { const x = rnd(i + 11) * LW + 20 * Math.sin(T * 0.7 + i), y = 200 + rnd(i + 31) * 280 + 12 * Math.cos(T * 0.9 + i); glow(x, y, 14, "#d9f99d", 0.6 * (0.5 + 0.5 * Math.sin(T * 3 + i))); }
    } else if (set === "mountain") {
      skyFill(night ? "#0a1230" : "#6fb2ee", night ? "#243566" : "#bfe0f7", night ? "#41507e" : "#fbe3bd");
      if (!night) sunAt(1000, 170, 36, T);
      mountain(220, 520, 330, "#7e8fb0", true); mountain(620, 640, 400, "#6a7ca0", true); mountain(1040, 560, 300, "#8a9bba", true);
      hills("#6f8f5e", 440, 16, 0.006, 2);
      cloudAt(((T * 14) % (LW + 300)) - 150, 130, 1.1, 0.9);
      groundFill("#8a8b5d", "#5b5a3a");
    } else if (set === "sea") {
      skyFill(night ? "#0a1230" : "#6ec6ff", night ? "#243566" : "#c6ebff", night ? "#41507e" : "#fff1cf");
      if (!night) sunAt(1020, 180, 38, T);
      ctx.fillStyle = "#2b8fd0"; ctx.fillRect(0, 330, LW, GROUND - 330);
      for (let r = 0; r < 4; r++) {
        ctx.strokeStyle = `rgba(255,255,255,${0.35 - r * 0.06})`; ctx.lineWidth = 3; ctx.beginPath();
        for (let x = 0; x <= LW; x += 14) { const y = 350 + r * 36 + 6 * Math.sin(x * 0.02 + T * (1.2 + r * 0.3) + r); if (x) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
        ctx.stroke();
      }
      const bx = 300 + 30 * Math.sin(T * 0.4), by = 392 + 4 * Math.sin(T * 1.6);
      ctx.fillStyle = "#6b3f1d"; ctx.beginPath(); ctx.moveTo(bx - 50, by); ctx.lineTo(bx + 50, by); ctx.lineTo(bx + 34, by + 22); ctx.lineTo(bx - 34, by + 22); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.moveTo(bx, by - 80); ctx.lineTo(bx + 40, by - 4); ctx.lineTo(bx, by - 4); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "#4a3320"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(bx, by - 84); ctx.lineTo(bx, by); ctx.stroke();
      groundFill("#ead7a4", "#c8b07a");
    } else if (set === "village") {
      skyFill(night ? "#0a1230" : "#79bff0", night ? "#243566" : "#cdeaf7", night ? "#41507e" : "#fdf1d0");
      if (!night) sunAt(1040, 150, 34, T);
      cloudAt(((T * 12 + 300) % (LW + 300)) - 150, 120, 1.0, 0.9);
      hills("#72ad65", 400, 20, 0.005, 0.5); hills("#5c9654", 450, 14, 0.007, 3);
      hut(210, GROUND - 6, 1.5); hut(560, GROUND - 24, 1.1); hut(1010, GROUND - 10, 1.4);
      tree(790, GROUND - 20, 0.9, "#5a3a1a", "#3f8a3a", "#4aa04a");
      groundFill("#c19a62", "#8a6a3c");
    } else if (set === "battlefield") {
      skyFill(night ? "#1a0a1e" : "#4a1f45", "#ff7a3d", "#ffd08a");
      sunAt(640, 400, 70, T);
      ctx.fillStyle = "#2a1226"; ctx.beginPath(); ctx.moveTo(0, GROUND); for (let x = 0; x <= LW; x += 40) ctx.lineTo(x, 400 + 40 * Math.sin(x * 0.01) + 20 * Math.sin(x * 0.03)); ctx.lineTo(LW, GROUND); ctx.fill();
      for (const fx of [150, 1130]) {
        ctx.fillStyle = "#4a3320"; ctx.fillRect(fx - 3, 200, 6, 310);
        ctx.fillStyle = "#c92a2a"; ctx.beginPath(); ctx.moveTo(fx + 3, 205); for (let i = 0; i <= 8; i++) ctx.lineTo(fx + 3 + i * 9, 205 + 6 * Math.sin(T * 4 + i * 0.7)); for (let i = 8; i >= 0; i--) ctx.lineTo(fx + 3 + i * 9, 255 + 6 * Math.sin(T * 4 + i * 0.7)); ctx.closePath(); ctx.fill();
      }
      for (let i = 0; i < 5; i++) { const x = ((i * 300 + T * 20) % (LW + 400)) - 200; ctx.fillStyle = "rgba(60,40,40,0.35)"; ctx.beginPath(); ctx.arc(x, 330 - i * 12, 80, 0, TAU); ctx.arc(x + 70, 340 - i * 12, 60, 0, TAU); ctx.fill(); }
      groundFill("#6b4631", "#3a2418");
      for (let i = 0; i < 24; i++) { const ph = (T * 0.2 + rnd(i)) % 1; glow(rnd(i + 3) * LW, GROUND - ph * 360, 7, "#ffb347", 0.8 * (1 - ph)); }
    } else {
      skyFill(night ? "#0a1230" : "#58b0f5", night ? "#243566" : "#a7dcfb", night ? "#41507e" : "#e6f6ff");
      if (!night) sunAt(1040, 150, 38, T);
      cloudAt(((T * 16) % (LW + 360)) - 180, 110, 1.3, 0.92); cloudAt(((T * 11 + 600) % (LW + 360)) - 180, 220, 1.0, 0.9);
      hills("#5bb06f", 400, 24, 0.005, 0.8); hills("#3f9a5a", 450, 18, 0.007, 2.2);
      groundFill("#4aa05a", "#2f7d46");
    }
    if (night) {
      ctx.fillStyle = "rgba(5,10,40,0.38)"; ctx.fillRect(0, 0, LW, GROUND + 2);
      for (let i = 0; i < 36; i++) { ctx.fillStyle = `rgba(255,255,255,${0.3 + 0.6 * Math.abs(Math.sin(T * 1.2 + i))})`; ctx.beginPath(); ctx.arc(rnd(i + 21) * LW, rnd(i + 41) * 260, 1.3, 0, TAU); ctx.fill(); }
      if (set !== "hall" && set !== "temple") { glow(160, 110, 100, "#fff6d6", 0.4); ctx.fillStyle = "#fff8e1"; ctx.beginPath(); ctx.arc(160, 110, 34, 0, TAU); ctx.fill(); }
    }
  }

  /* ================================================================== main draw */
  function draw(c) {
    const { t, T, u, th, s, dur } = c;
    const P = getPlan(s);
    if (!P.figs[0] || !P.figs[0].style) P.figs.forEach((f) => { f.style = styleOf(f); });
    const bodyFrac = Math.max(0.05, P.u1 - P.u0);
    const b = clamp01((u - P.u0) / bodyFrac);
    const bodySec = dur * bodyFrac;
    const sts = figureStates(P, b, bodySec, T, t);

    // screen shake from any "break" beat
    let shakeAmp = 0, breakTb = -1, breakBeat = null;
    for (const bt of P.beats) if (bt.kind === "break") { const tb = (b - bt.f0) * bodySec; if (tb > 0) { breakTb = tb; breakBeat = bt; } }
    if (breakTb >= 0 && breakTb < 1.2) shakeAmp = 14 * (1 - breakTb / 1.2);

    ctx.save();
    if (shakeAmp > 0) ctx.translate(Math.sin(T * 61) * shakeAmp, Math.cos(T * 53) * shakeAmp * 0.7);
    drawSetting(P, T, t);

    // who is holding which prop
    const held = new Set();
    P.figs.forEach((f, i) => { if (sts[i].hold) held.add(sts[i].hold); });
    // props at rest (behind characters)
    P.props.forEach((pr, pi) => {
      if (pr.kind === "throne") return;
      if (held.has(pr.kind) && !(breakBeat && breakBeat.prop === pi && sts.every((s2) => !s2.hold))) return;
      let glowK = 0;
      for (const bt of P.beats) if ((bt.kind === "show" || bt.kind === "lift" || bt.kind === "fail" || bt.kind === "string") && bt.prop === pi && b >= bt.f0 && b <= bt.f1) glowK = 1;
      if (t < 1.6 && pr.kind === "bow") glowK = Math.max(glowK, 0.6);
      const bt = breakBeat && breakBeat.prop === pi ? breakTb : 0;
      drawRestProp(pr, T, glowK, bt);
    });

    // characters: back row first, then by depth
    const order = P.figs.map((f, i) => i).sort((a, bb) => {
      const fa = P.figs[a], fb = P.figs[bb];
      if (fa.back !== fb.back) return fa.back ? -1 : 1;
      return fa.y0 - fb.y0 || sts[a].x - sts[bb].x;
    });
    const infos = [];
    for (const i of order) {
      const fig = P.figs[i];
      const big = P.props.some((p) => p.kind === "bow");
      infos[i] = drawFigure(fig, sts[i], T, big);
    }

    // effects
    ctx.save();
    ctx.shadowColor = "transparent";
    P.figs.forEach((fig, i) => {
      const st = sts[i], inf = infos[i];
      if (!inf) return;
      if (st.speak && fig.gi === 0) bubble(inf.headX + 40, inf.headY - 34, T, "talk");
      if (st.hearts) for (let k = 0; k < 5; k++) { const ph = (T * 0.45 + k / 5 + fig.phase * 0.1) % 1; heart(inf.headX + Math.sin(ph * 6 + k) * 34 + (k - 2) * 12, inf.headY - 20 - ph * 110, 1.0 + 0.5 * (1 - ph), Math.sin(ph * Math.PI)); }
      if (st.sparkle) for (let k = 0; k < 4; k++) { const ph = (T * 0.8 + k / 4 + fig.phase * 0.1) % 1; sparkle(inf.headX + Math.cos(k * 1.9 + fig.phase) * 62, inf.headY - 20 + Math.sin(k * 2.3 + fig.phase) * 46 - ph * 10, 5 + 9 * Math.sin(ph * Math.PI), Math.sin(ph * Math.PI)); }
    });
    // break burst
    if (breakBeat && breakTb >= 0) {
      const bp = P.props[breakBeat.prop];
      let cx = bp.x, cy = GROUND - 150;
      P.figs.forEach((f, i) => { if (sts[i].brokenP > 0 && infos[i]) { cx = infos[i].hand.x * 0 + infos[i].x; cy = infos[i].top + 40; } });
      const k = clamp01(breakTb / 0.9);
      if (breakTb < 0.25) { ctx.fillStyle = `rgba(255,255,255,${0.75 * (1 - breakTb / 0.25)})`; ctx.fillRect(-20, -20, LW + 40, LH + 40); }
      for (let r = 0; r < 3; r++) { const kk = clamp01((breakTb - r * 0.12) / 0.8); if (kk > 0 && kk < 1) { ctx.strokeStyle = `rgba(255,236,170,${(1 - kk) * 0.8})`; ctx.lineWidth = 8 * (1 - kk) + 2; ctx.beginPath(); ctx.arc(cx, cy, 30 + kk * 340, 0, TAU); ctx.stroke(); } }
      for (let q = 0; q < 14; q++) { const a = (q / 14) * TAU + 0.3, d = 20 + easeOutCubic(k) * (160 + 90 * rnd(q + 4)); ctx.fillStyle = `rgba(255,214,102,${1 - k})`; ctx.beginPath(); ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 5 * (1 - k) + 1, 0, TAU); ctx.fill(); }
      comicText("CRACK!", cx, Math.max(150, cy - 120), clamp01(breakTb / 0.6) * (breakTb < 1.8 ? 1 : clamp01(1 - (breakTb - 1.8) / 0.4)), T);
    }
    ctx.restore();
    ctx.restore();
  }

  return { draw, describe, summary, plan: getPlan };
}
