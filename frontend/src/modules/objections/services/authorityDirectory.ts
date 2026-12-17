// gov.kz/org/kvga/about/structure — направления и руководители на 17.12.2026.
// Идентификаторы существующих направлений сохранены для старых карточек.
// Сотрудники для исполнения и кабинет ДВГА — демонстрационные.
const deputyNames: Record<string, string> = {
  d1: "Ахметов Ренад Калидулович",
  d2: "Турегелдиев Раманхан Абитханович",
  d5: "Исаков Кулмуханбет Мирзахметович",
  d4: "Нукаев Олжас Ергазинович",
};
export const deputies = Object.keys(deputyNames);
export const units = [
  {
    id: "audit",
    deputy: "d1",
    short: "Аудит соответствия",
    name: "Управление аудита соответствия",
    head: "Ашанова Асель Курмангалиевна",
    staff: ["Жумаев М. Б.", "Омарова А. С."],
  },
  {
    id: "desk",
    deputy: "d2",
    short: "Камеральный контроль",
    name: "Управление камерального контроля",
    head: "Нурмаханов Еркебулан Нурланович",
    staff: ["Мусина Д. К.", "Жакупов Е. С."],
  },
  {
    id: "coordination",
    deputy: "d2",
    short: "Координация бухучёта и аудита",
    name: "Управление координации в сфере бухгалтерского учета и финансовой отчетности, аудиторской и оценочной деятельности",
    head: "Түсіпберген Рүстем Асқарұлы",
    staff: ["Кенесов Р. Б.", "Смагулова М. Н."],
  },
  {
    id: "interaction",
    deputy: "d5",
    short: "Взаимодействие с органами госаудита",
    name: "Управление по взаимодействию с органами государственного аудита",
    head: "Жаркеева Альмира Жорылкасыновна",
    staff: ["Есенов Н. А.", "Тулегенова Л. С."],
  },
  {
    id: "legal",
    deputy: "d5",
    short: "Юридическое управление",
    name: "Юридическое управление",
    head: "Омаров Асет Болатович",
    staff: ["Абдрахманов Т. А.", "Каримова А. Н."],
  },
  {
    id: "finance",
    deputy: "d4",
    short: "Аудит финансовой отчётности",
    name: "Управление аудита финансовой отчетности",
    head: "Ахмедов Аскар Жакияевич",
    staff: ["Кабдолова К. А.", "Ким В. П."],
  },
  {
    id: "risk",
    deputy: "d4",
    short: "Цифровизация и анализ рисков",
    name: "Управление цифровизации и анализа рисков",
    head: "Букаев Жалгас Багитжанович",
    staff: ["Юсупов М. К.", "Исина Г. А."],
  },
];
export const unassignedUnits = [
  {
    name: "Управление работы с персоналом и ведомственного контроля",
    head: "Бексеитова Айгуль Мухтарқызы",
  },
  {
    name: "Управление по обеспечению деятельности",
    head: "Халык Балтабек Сагындыкович",
  },
  { name: "Управление анализа и отчетности", head: "Мутиев Маулен Аскарович" },
  {
    name: "Управление контроля качества",
    head: "Шайназарова Шолпан Болатовна",
  },
];
export const dvgaHead = "dvga";
const dvgaStaff = ["Сейтов А. К.", "Иманова Д. С.", "Ким М. В."];
export const unitById = (id?: string) => units.find((u) => u.id === id);
export const staffOf = (id: string) =>
  (id === dvgaHead ? dvgaStaff : unitById(id)?.staff || []).map((name, i) => ({
    id: id + "-" + i,
    name,
  }));
export function person(id?: string) {
  if (!id) return "Не назначен";
  if (id === dvgaHead) return "Руководитель ДВГА";
  if (deputies.includes(id)) return deputyNames[id];
  return (
    unitById(id)?.head ||
    staffOf(id.split("-")[0]).find((s) => s.id === id)?.name ||
    "—"
  );
}
export function staffLabel(id: string) {
  if (id === dvgaHead) return person(id);
  if (id.startsWith("dvga-")) return "Исполнитель ДВГА · " + person(id);
  if (deputies.includes(id)) return "Зампред · " + person(id);
  const unit = unitById(id.split("-")[0]);
  return unit
    ? (unit.id === id ? "Руководитель" : "Исполнитель") +
        " · " +
        person(id) +
        " · " +
        unit.short
    : person(id);
}
