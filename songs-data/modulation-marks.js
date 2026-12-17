/**
 * Проверка пометок модуляции: `{mod:+1}` — с этой части песня звучит на
 * полутон выше, чем до неё (см. `lib/chordInherit.js`).
 *
 * Зачем: ошибка в пометке ничего не роняет, она молча меняет смысл. Пометку
 * без знака (`{mod:1}`) или не в начале части песенник не узнает — она
 * печаталась бы надписью «mod:1» над строкой, а модуляции не было бы вовсе.
 *
 * Правила:
 *   - пометка стоит в самом начале части — сразу после «N.» или «Припев:»;
 *   - значение со знаком, от −5 до +6, не ноль: `{mod:+2}`, `{mod:-1}` —
 *     каждая тональность ровно по разу (`MOD_MIN`/`MOD_MAX` в lib/chordInherit.js).
 *
 * Формат пометки дублирует `MOD_RE` из `lib/chordInherit.js` сознательно:
 * `lib/` — ESM для браузера, `songs-data/` — CommonJS-инструменты сборки.
 */

/** Любая скобка, похожая на пометку модуляции, — и правильная, и с ошибкой. */
const ANY_MOD_RE = /\{\s*mod\b[^}]*\}/gi;
const VALID_RE = /^\{mod:(?:\+[1-6]|-[1-5])\}$/;
const HEADER_RE = /^(\d+\.|Припев[:.])\s*$/i;

function checkModulationMarks(lines) {
  const errors = [];
  lines.forEach((line, i) => {
    for (const m of line.matchAll(ANY_MOD_RE)) {
      const token = m[0];
      if (!VALID_RE.test(token)) {
        errors.push({
          line: i + 1,
          message: `Пометка модуляции ${token}: нужен сдвиг со знаком от −5 до +6, например {mod:+1} или {mod:-2}`,
        });
        continue;
      }
      if (!HEADER_RE.test(line.slice(0, m.index).trim())) {
        errors.push({
          line: i + 1,
          message: `Пометка модуляции ${token} стоит не в начале части — ставьте сразу после «N.» или «Припев:»`,
        });
      }
    }
  });
  return errors;
}

module.exports = { checkModulationMarks };
