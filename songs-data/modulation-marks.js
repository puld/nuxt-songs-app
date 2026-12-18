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
 *   - или в самом конце последнего куплета варианта («дальше выше на N»:
 *     припев, который поётся после него, — в новой тональности). Только
 *     там: в середине песни то же самое пишется пометкой в начале следующей
 *     части, а без припева выше в варианте её некому применить;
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
const PART_RE = /^\s*(\d+\.|Припев[:.\s]|Припев$)/i;
const VERSE_RE = /^\s*\d+\./;
const CHORUS_RE = /^\s*Припев/i;
/** Начало варианта: «(а)», «(вариант для сестёр)» — как в splitVariants (parse.js). */
const VARIANT_RE = /^\s*\([^)]+\)/;

/**
 * Пометка в конце строки — конец последнего куплета варианта, и выше в
 * варианте есть припев. Иначе — текст ошибки.
 */
function endMarkProblem(lines, i) {
  for (let j = i + 1; j < lines.length; j++) {
    const next = lines[j].trim();
    if (!next) continue;
    if (VARIANT_RE.test(next)) break;
    return 'стоит в конце части, но это не последняя часть варианта — ставьте её в начало следующей части';
  }
  let header = null;
  let chorus = false;
  for (let j = i; j >= 0; j--) {
    if (VARIANT_RE.test(lines[j]) && j < i) break;
    if (!PART_RE.test(lines[j])) continue;
    if (header === null) header = lines[j];
    else if (CHORUS_RE.test(lines[j])) chorus = true;
  }
  if (!header || !VERSE_RE.test(header)) return 'в конце ставится только после последнего куплета';
  if (!chorus) return 'в конце куплета сдвигает припев после него, а припева выше нет — ставьте в начало части';
  return null;
}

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
      if (HEADER_RE.test(line.slice(0, m.index).trim())) continue;
      if (!line.slice(m.index + token.length).trim()) {
        const problem = endMarkProblem(lines, i);
        if (problem) errors.push({ line: i + 1, message: `Пометка модуляции ${token} ${problem}` });
        continue;
      }
      errors.push({
        line: i + 1,
        message: `Пометка модуляции ${token} стоит не в начале части — ставьте сразу после «N.» или «Припев:», или в самом конце последнего куплета`,
      });
    }
  });
  return errors;
}

module.exports = { checkModulationMarks };
