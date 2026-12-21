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
// Полные данные тестовых сотрудников для печатной формы ответа КВГА.
const demoStaff = (chief: string, expert: string) => [
  { fullName: chief, position: { ru: "Главный эксперт", kk: "Бас сарапшы" } },
  { fullName: expert, position: { ru: "Эксперт", kk: "Сарапшы" } },
];
export const units = [
  {
    id: "audit",
    deputy: "d1",
    short: "Аудит соответствия",
    name: "Управление аудита соответствия",
    head: "Ашанова Асель Курмангалиевна",
    staff: demoStaff("Жумаев Марат Болатович", "Омарова Алия Сериковна"),
  },
  {
    id: "desk",
    deputy: "d2",
    short: "Камеральный контроль",
    name: "Управление камерального контроля",
    head: "Нурмаханов Еркебулан Нурланович",
    staff: demoStaff("Мусина Дана Кайратовна", "Жакупов Ерлан Серикович"),
  },
  {
    id: "coordination",
    deputy: "d2",
    short: "Координация бухучёта и аудита",
    name: "Управление координации в сфере бухгалтерского учета и финансовой отчетности, аудиторской и оценочной деятельности",
    head: "Түсіпберген Рүстем Асқарұлы",
    staff: demoStaff("Кенесов Рустем Берикович", "Смагулова Мадина Нурлановна"),
  },
  {
    id: "interaction",
    deputy: "d5",
    short: "Взаимодействие с органами госаудита",
    name: "Управление по взаимодействию с органами государственного аудита",
    head: "Жаркеева Альмира Жорылкасыновна",
    staff: demoStaff("Есенов Нурлан Аскарович", "Тулегенова Лаура Сериковна"),
  },
  {
    id: "legal",
    deputy: "d5",
    short: "Юридическое управление",
    name: "Юридическое управление",
    head: "Омаров Асет Болатович",
    staff: demoStaff("Абдрахманов Тимур Аманович", "Каримова Алия Нурлановна"),
  },
  {
    id: "finance",
    deputy: "d4",
    short: "Аудит финансовой отчётности",
    name: "Управление аудита финансовой отчетности",
    head: "Ахмедов Аскар Жакияевич",
    staff: demoStaff("Кабдолова Карина Азаматовна", "Ким Виктор Павлович"),
  },
  {
    id: "risk",
    deputy: "d4",
    short: "Цифровизация и анализ рисков",
    name: "Управление цифровизации и анализа рисков",
    head: "Букаев Жалгас Багитжанович",
    staff: demoStaff("Юсупов Мурат Канатович", "Исина Гульнар Аскаровна"),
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
// Тестовые сотрудники территориального кабинета.
const dvgaProfiles = [
  { fullName: "Сейтов Арман Канатович", position: "Главный специалист" },
  { fullName: "Иманова Дина Сериковна", position: "Главный специалист" },
  { fullName: "Ким Марат Викторович", position: "Ведущий специалист" },
];
const dvgaManager = {
  fullName: "Алиев Тимур Серикович",
  position: "Руководитель ДВГА",
};
const dvgaStaff = dvgaProfiles.map((p) => p.fullName);
export function letterPerson(
  id: string,
): import("../../../types").LetterPerson {
  if (id === dvgaHead) return { ...dvgaManager };
  if (id.startsWith("dvga-")) {
    const profile = dvgaProfiles[Number(id.slice(5))];
    if (profile) return { ...profile };
  }
  const info = kvgaPrintPerson(id);
  if (!info) throw Error("Сотрудник не найден в справочнике.");
  return { fullName: info.fullName, position: info.position.ru };
}
export function historyPerson(id: string) {
  if (id === "Система") return id;
  const { fullName, position } = letterPerson(id);
  const unit = unitById(id.split("-")[0]);
  const department = unit?.name || (id.startsWith("dvga") ? "ДВГА" : "КВГА");
  return [
    fullName,
    position,
    ...(position.endsWith(department) ? [] : [department]),
  ].join(" · ");
}
export const unitById = (id?: string) => units.find((u) => u.id === id);
export const staffOf = (id: string) => {
  const names =
    id === dvgaHead
      ? dvgaStaff
      : (unitById(id)?.staff || []).map(({ fullName }) => {
          const [surname, ...rest] = fullName.split(" ");
          return [surname, ...rest.map((part) => part[0] + ".")].join(" ");
        });
  return names.map((name, i) => ({ id: id + "-" + i, name }));
};

export function kvgaPrintPerson(id?: string) {
  if (!id) return;
  if (deputies.includes(id))
    return {
      fullName: deputyNames[id],
      position: {
        ru: "Заместитель председателя КВГА",
        kk: "ІМАК төрағасының орынбасары",
      },
    };
  const head = unitById(id);
  if (head)
    return {
      fullName: head.head,
      position: { ru: "Руководитель управления", kk: "Басқарма басшысы" },
    };
  const [unit, index] = id.split("-");
  return unitById(unit)?.staff[Number(index)];
}
export type KvgaPrintPerson = NonNullable<ReturnType<typeof kvgaPrintPerson>>;
export function person(id?: string) {
  if (!id) return "Не назначен";
  if (id === dvgaHead) return dvgaManager.fullName;
  if (deputies.includes(id)) return deputyNames[id];
  return (
    unitById(id)?.head ||
    staffOf(id.split("-")[0]).find((s) => s.id === id)?.name ||
    "—"
  );
}
export function staffLabel(id: string) {
  if (id === dvgaHead) return "Руководитель ДВГА · " + person(id);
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
