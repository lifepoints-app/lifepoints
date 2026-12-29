import { fireEvent, render, within } from "@testing-library/react-native";

import { Colors } from "@/constants/Colors";
import { Press } from "@/constants/Motion";

import TaskPickerSheet from "./TaskPickerSheet";

const recent = [
  {
    id: "t-1",
    title: "Joggen",
    icon: "fitnessCat",
    points: 15,
    completedAt: "2026-12-04T10:00:00.000Z",
    disabled: false
  },
  {
    id: "t-2",
    title: "Müll sammeln",
    icon: "trash",
    points: 40,
    completedAt: "2026-12-04T08:00:00.000Z",
    disabled: false
  }
];
const all = [
  { id: "t-3", title: "Fahrrad statt Auto", icon: "bicycle", points: 30, disabled: true },
  { id: "t-4", title: "Joga am Morgen", icon: "leaf", points: 10, disabled: true }
];

const setup = (props = {}) => {
  const handlers = {
    onClose: jest.fn(),
    onSelectTask: jest.fn(),
    onContinue: jest.fn(),
    onBrowseCatalog: jest.fn()
  };
  const utils = render(
    <TaskPickerSheet
      isVisible
      recent={recent}
      all={all}
      selectedTaskId={null}
      canContinue={false}
      {...handlers}
      {...props}
    />
  );
  return utils.then((rendered) => ({ ...rendered, ...handlers }));
};

// Icons sind für Screenreader ausgeblendet (die Beschriftung sitzt an der Zeile), sichtbar sind sie trotzdem
const HIDDEN = { includeHiddenElements: true };

// Ticket „Task-Menü (Bottom-Sheet)“.
describe("TaskPickerSheet", () => {
  // Deckt ab: Zwei Abschnitte: „Zuletzt erledigt · 24 h“ oben, „Alle Tasks“ darunter.
  // Ablauf: Überschriften und Tasks stehen von oben nach unten in der richtigen Reihenfolge, jeder Task ist ein Button.
  it("lists recently completed tasks on top and all other tasks below", async () => {
    const { getByTestId, getByRole } = await setup();
    const expected = [
      "Recently completed · 24 h",
      "Joggen",
      "Müll sammeln",
      "All tasks",
      "Fahrrad statt Auto",
      "Joga am Morgen"
    ];

    const shown = within(getByTestId("task-picker-list")).getAllByText(new RegExp(`^(${expected.join("|")})$`));
    expect(shown.map((element) => element.children.join(""))).toEqual(expected);
    for (const task of [...recent, ...all]) {
      expect(getByRole("button", { name: task.title })).toBeTruthy();
    }
  });

  // Deckt ab: Erledigte Tasks zeigen die verdienten LP.
  // Ablauf: In der Zeile „Müll sammeln“ steht „+40 LP“.
  it("shows the earned LP of a completed task", async () => {
    const { getByRole } = await setup();
    expect(within(getByRole("button", { name: "Müll sammeln" })).getByText("+40 LP")).toBeTruthy();
  });

  // Deckt ab: Antippen wählt einen Task, das Sheet bleibt offen.
  // Ablauf: Tippen → onSelectTask("t-2"), onClose wird nicht aufgerufen.
  it("selects a completed task and stays open", async () => {
    const { getByRole, onSelectTask, onClose } = await setup();

    await fireEvent.press(getByRole("button", { name: "Müll sammeln" }));

    expect(onSelectTask).toHaveBeenCalledWith("t-2");
    expect(onClose).not.toHaveBeenCalled();
  });

  // Deckt ab: Entscheidung: nicht erledigte Tasks sind ausgegraut und nicht wählbar.
  // Ablauf: Zeile ist blasser mit grauem Text und Icon (eine erledigte nicht), deaktiviert, Tippen wählt nichts.
  it("greys out tasks that were not completed and does not select them", async () => {
    const { getByRole, onSelectTask } = await setup();
    const row = getByRole("button", { name: "Fahrrad statt Auto" });
    const doneRow = getByRole("button", { name: "Joggen" });

    expect(row).toHaveStyle({ opacity: Press.disabledOpacity });
    expect(within(row).getByText("Fahrrad statt Auto")).toHaveStyle({ color: Colors.textMuted });
    expect(within(row).getByTestId(/^remix-icon-/, HIDDEN)).toHaveStyle({ color: Colors.textMuted });
    expect(doneRow).not.toHaveStyle({ opacity: Press.disabledOpacity });
    expect(within(doneRow).getByText("Joggen")).toHaveStyle({ color: Colors.text });

    expect(row).toBeDisabled();
    await fireEvent.press(row);
    expect(onSelectTask).not.toHaveBeenCalled();
  });

  // Deckt ab: Gewählter Task ist markiert (Häkchen/Hervorhebung).
  // Ablauf: selectedTaskId t-1 → Zeile „Joggen“ selected, mit Rand und Häkchen in Akzentfarbe, andere nicht.
  it("marks the selected task", async () => {
    const { getByTestId } = await setup({ selectedTaskId: "t-1" });
    const list = within(getByTestId("task-picker-list"));

    const selected = list.getByRole("button", { name: "Joggen" });
    const other = list.getByRole("button", { name: "Müll sammeln" });

    expect(selected).toBeSelected();
    expect(selected).toHaveStyle({ borderWidth: 1, borderColor: Colors.accent });
    expect(within(selected).getByTestId("remix-icon-check-line", HIDDEN)).toHaveStyle({ color: Colors.accent });

    expect(other).not.toBeSelected();
    expect(other).not.toHaveStyle({ borderColor: Colors.accent });
    expect(within(other).queryByTestId("remix-icon-check-line", HIDDEN)).toBeNull();
  });

  // Deckt ab: Suchfeld filtert beide Abschnitte.
  // Ablauf: Eingabe „jo“ → „Joggen“ und „Joga am Morgen“ bleiben, die anderen verschwinden.
  it("filters both sections with the search field", async () => {
    const { getByPlaceholderText, getByRole, queryByRole } = await setup();

    await fireEvent.changeText(getByPlaceholderText("Search tasks"), "jo");

    expect(getByRole("button", { name: "Joggen" })).toBeTruthy();
    expect(getByRole("button", { name: "Joga am Morgen" })).toBeTruthy();
    expect(queryByRole("button", { name: "Müll sammeln" })).toBeNull();
    expect(queryByRole("button", { name: "Fahrrad statt Auto" })).toBeNull();
  });

  // Deckt ab: Review PR #15, Punkt 3: keine leere Überschrift „Zuletzt erledigt“ beim Suchen.
  // Ablauf: „fahrrad“ trifft nur „Alle Tasks“ → Überschrift „Zuletzt erledigt“ verschwindet, „Alle Tasks“ bleibt.
  it("hides the recent heading when the search matches only other tasks", async () => {
    const { getByPlaceholderText, getByText, queryByText } = await setup();

    await fireEvent.changeText(getByPlaceholderText("Search tasks"), "fahrrad");

    expect(queryByText("Recently completed · 24 h")).toBeNull();
    expect(getByText("All tasks")).toBeTruthy();
  });

  // Deckt ab: Edge-Case: Suche ohne Treffer.
  // Ablauf: Unbekannter Begriff → Hinweis „No matching tasks“.
  it("says so when the search finds nothing", async () => {
    const { getByPlaceholderText, getByText } = await setup();
    await fireEvent.changeText(getByPlaceholderText("Search tasks"), "schwimmen");
    expect(getByText("No matching tasks")).toBeTruthy();
  });

  // Deckt ab: Offener Punkt „Leerer Zustand“: Hinweis mit Link zum Katalog.
  // Ablauf: recent leer → Hinweistext; „Go to catalog“ ruft onBrowseCatalog auf.
  it("points to the catalog when nothing was completed in the last 24 h", async () => {
    const { getByText, getByRole, onBrowseCatalog } = await setup({ recent: [] });

    expect(getByText("You haven't completed a task in the last 24 hours.")).toBeTruthy();
    await fireEvent.press(getByRole("button", { name: "Go to catalog" }));
    expect(onBrowseCatalog).toHaveBeenCalledTimes(1);
  });

  // Deckt ab: Task-Auswahl und „→“ fahren mit hoch und bilden den Kopf des Sheets; direkt weiter aus dem Menü.
  // Ablauf: Im Kopf (testID task-picker-header) stehen der gewählte Task und „Continue“; Tippen ruft onContinue auf.
  it("has the task bar with the arrow as its header", async () => {
    const { getByTestId, onContinue } = await setup({ selectedTaskId: "t-1", canContinue: true });
    const header = getByTestId("task-picker-header");

    expect(within(header).getByRole("button", { name: "Joggen" })).toBeTruthy();
    await fireEvent.press(within(header).getByRole("button", { name: "Continue" }));
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  // Deckt ab: „→“ im Kopf ist ohne Auswahl deaktiviert.
  // Ablauf: canContinue false → Pfeil im Kopf deaktiviert, Tippen ruft nichts auf.
  it("disables the arrow in the header while it cannot continue", async () => {
    const { getByTestId, onContinue } = await setup();
    const arrow = within(getByTestId("task-picker-header")).getByRole("button", { name: "Continue" });

    expect(arrow).toBeDisabled();
    await fireEvent.press(arrow);
    expect(onContinue).not.toHaveBeenCalled();
  });
});
