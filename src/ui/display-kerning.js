const JOINER = String.fromCharCode(0x2060);
const STRAIGHT_DOWN = "TVWY";
const PUNCTUATION = ".,";
const WORD_GAP = 0.12;

const PAIRS = new Map([
  ["AV", -0.075], ["VA", -0.075], ["AW", -0.055], ["WA", -0.055], ["AY", -0.075], ["YA", -0.075], ["AT", -0.07], ["TA", -0.07],
  ["LT", -0.09], ["LV", -0.085], ["LW", -0.06], ["LY", -0.09], ["FA", -0.05], ["PA", -0.06], ["KO", -0.025], ["RT", -0.015],
  ["RV", -0.02], ["RY", -0.025], ["AC", -0.02], ["AG", -0.02], ["AO", -0.02], ["AQ", -0.02], ["AU", -0.015], ["OA", -0.02],
  ["QA", -0.015], ["DA", -0.02], ["OV", -0.02], ["VO", -0.02], ["OT", -0.02], ["TO", -0.02], ["OY", -0.025], ["YO", -0.025],
  ["OX", -0.015], ["XO", -0.015], ["OW", -0.015], ["WO", -0.015], ["TJ", -0.03], ["L'", -0.09], ["L’", -0.09], ["'A", -0.06],
  ["’A", -0.06], ["T-", -0.05], ["-T", -0.05], ["V-", -0.035], ["-V", -0.035], ["Y-", -0.05], ["-Y", -0.05], ["11", -0.03],
]);

for (const letter of STRAIGHT_DOWN) {
  for (const mark of PUNCTUATION) {
    PAIRS.set(`${letter}${mark}`, letter === "W" ? -0.06 : letter === "V" ? -0.08 : -0.09);
  }
}
for (const [letter, amount] of [["F", -0.07], ["P", -0.08], ["r", -0.06], ["y", -0.05], ["v", -0.05], ["w", -0.04]]) {
  for (const mark of PUNCTUATION) {
    PAIRS.set(`${letter}${mark}`, amount);
  }
}
for (const [letter, amount] of [["T", -0.07], ["Y", -0.07], ["V", -0.05], ["W", -0.04]]) {
  for (const follower of "aceosuy") {
    PAIRS.set(`${letter}${follower}`, letter === "T" || follower === "a" || follower === "e" || follower === "o" ? amount : amount * 0.6);
  }
}

const ENTITIES = Object.freeze({ "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&#39;": "'" });

function tokens(markup) {
  const list = [];
  let index = 0;
  while (index < markup.length) {
    const char = markup[index];
    if (char === "<") {
      const end = markup.indexOf(">", index);
      const stop = end === -1 ? markup.length : end + 1;
      list.push({ tag: markup.slice(index, stop) });
      index = stop;
      continue;
    }
    if (char === "&") {
      const end = markup.indexOf(";", index);
      if (end !== -1 && end - index <= 8) {
        const entity = markup.slice(index, end + 1);
        list.push({ text: entity, char: ENTITIES[entity] ?? "?" });
        index = end + 1;
        continue;
      }
    }
    const symbol = String.fromCodePoint(markup.codePointAt(index));
    list.push({ text: symbol, char: symbol });
    index += symbol.length;
  }
  return list;
}

export function kerningOf(pair) {
  return PAIRS.get(pair) ?? 0;
}

export function kernDisplay(markup, size) {
  const source = String(markup ?? "");
  const spans = [];
  let previous = null;
  let changed = false;
  const output = tokens(source).map((token) => {
    if (token.tag !== undefined) {
      if (/^<span\b/i.test(token.tag)) {
        spans.push(/\b(font_family|face|font|font_desc)=/i.test(token.tag));
      } else if (/^<\/span>/i.test(token.tag)) {
        spans.pop();
      }
      return token.tag;
    }
    const foreign = spans.includes(true);
    if (!foreign && token.char === " " && previous !== null && previous !== " ") {
      previous = token.char;
      changed = true;
      return `<span letter_spacing="${Math.round(WORD_GAP * size * 1024)}">${token.text}</span>`;
    }
    const amount = foreign || previous === null ? 0 : kerningOf(`${previous}${token.char}`);
    previous = foreign ? null : token.char;
    const shift = Math.round(amount * size * 1024);
    if (shift === 0) {
      return token.text;
    }
    changed = true;
    return `<span letter_spacing="${shift}">${JOINER}</span>${token.text}`;
  });
  return changed ? output.join("") : source;
}
