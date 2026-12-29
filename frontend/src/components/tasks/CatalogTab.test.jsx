import { Animated } from "react-native";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, userEvent, within } from "@testing-library/react-native";
import { router } from "expo-router";

import { runsKeys } from "@/api/runs/runsOptions";

import CatalogTab from "./CatalogTab";

// Echte Hooks, Queries und TaskItem; nur der HTTP-Aufruf ist gemockt
const mockApiRequest = jest.fn();
jest.mock("@/api/client/api", () => ({
  apiRequest: (...args) => mockApiRequest(...args)
}));

// Form des Backends (TaskDto)
const taskDto = (id, title, categories, lifepoints) => ({
  id,
  slug: title.toLowerCase().replace(" ", "-"),
  title,
  description: "",
  categories,
  icon: "bed",
  image: null,
  substeps: [],
  inputUnit: null,
  estimatedMinutes: 5,
  lifepoints
});
const bed = taskDto("0190a5c4-7d1e-7c3a-9b2e-1f2a3b4c5d6e", "Bed Boost", ["selfcare"], 75);
const plant = taskDto("0190a5c4-7d1e-7c3a-9b2e-1f2a3b4c5d6f", "Plant Daddy", ["selfcare"], 40);
const thanks = taskDto("0190a5c4-7d1e-7c3a-9b2e-1f2a3b4c5d70", "Digital Thanks", ["digital"], 20);
const activeRunDto = { id: "run-1", status: "active", startedAt: "2026-12-10T07:00:00.000Z", task: bed };

const apiError = (status, code) => Object.assign(new Error(code), { status, code });
const card = (title) => screen.getByRole("button", { name: new RegExp(title) });

describe("CatalogTab", () => {
  let queryClient;
  // Antworten des Backends je Adresse: Wert oder Error. Jede andere Adresse gibt es nicht (404).
  let responses;

  const renderCatalog = () =>
    render(
      <QueryClientProvider client={queryClient}>
        <CatalogTab scrollY={new Animated.Value(0)} onOpenInstaTracking={jest.fn()} />
      </QueryClientProvider>
    );

  beforeEach(() => {
    jest.clearAllMocks();
    responses = {
      "/tasks?limit=200": { data: [bed, plant, thanks] },
      "/runs?status=active&limit=100": { data: [] }
    };
    mockApiRequest.mockReset();
    mockApiRequest.mockImplementation(async (endpoint) => {
      const response = responses[endpoint] ?? apiError(404, "not_found");
      if (response instanceof Error) throw response;
      return response;
    });
    // gcTime Infinity: keine Aufräum-Timer, die Jest nach den Tests offen halten
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  });

  afterEach(() => {
    queryClient.clear();
  });

  // Deckt ab: Tasks aus GET /tasks erscheinen als Karten mit LP unter ihrer Kategorie
  it("loads the catalog and shows the tasks by category", async () => {
    await renderCatalog();

    expect(await screen.findByText("Bed Boost")).toBeTruthy();
    expect(within(card("Bed Boost")).getByText(/75/)).toBeTruthy();
    expect(within(card("Digital Thanks")).getByText(/20/)).toBeTruthy();
    expect(screen.getByText("Selfcare")).toBeTruthy();
    expect(screen.getByText("Digital")).toBeTruthy();
    expect(screen.queryByText("No tasks available")).toBeNull();
  });

  // Deckt ab: Ein Task mit mehreren Kategorien steht in jeder davon, auch wenn er der einzige Task einer Kategorie ist
  it("shows a task with several categories under each of them", async () => {
    const meal = taskDto("0190a5c4-7d1e-7c3a-9b2e-1f2a3b4c5d71", "Share a Meal", ["selfcare", "community"], 30);
    responses["/tasks?limit=200"] = { data: [bed, meal, thanks] };
    await renderCatalog();
    await screen.findByText("Bed Boost");

    // Überschriften und Karten in der Reihenfolge auf dem Bildschirm
    const texts = screen.getAllByText(/^(Selfcare|Community|Digital|Bed Boost|Share a Meal|Digital Thanks)$/);
    expect(texts.map((element) => element.props.children)).toEqual([
      "Selfcare",
      "Bed Boost",
      "Share a Meal",
      "Community",
      "Share a Meal",
      "Digital",
      "Digital Thanks"
    ]);
  });

  // Deckt ab: Die Karte öffnet genau ihren Task. userEvent löst nur am nativen Element aus,
  // eine Karte ohne Handler fiele mit fireEvent nicht auf.
  it("opens the detail page of the pressed task", async () => {
    await renderCatalog();
    await screen.findByText("Plant Daddy");

    await userEvent.press(card("Plant Daddy"));

    expect(router.push.mock.calls).toEqual([[`/task/${plant.id}`]]);
  });

  // Deckt ab: Ein Ladefehler ist kein leerer Katalog, und „Try again“ lädt wirklich neu
  it("shows a load error and loads the catalog on retry", async () => {
    responses["/tasks?limit=200"] = apiError(500, "internal_error");
    await renderCatalog();

    expect(await screen.findByText("Could not load tasks")).toBeTruthy();
    expect(screen.queryByText("No tasks available")).toBeNull();

    responses["/tasks?limit=200"] = { data: [bed] };
    await userEvent.press(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Bed Boost")).toBeTruthy();
    expect(screen.queryByText("Could not load tasks")).toBeNull();
  });

  it("shows the empty state when the backend has no tasks", async () => {
    responses["/tasks?limit=200"] = { data: [] };
    await renderCatalog();

    expect(await screen.findByText("No tasks available")).toBeTruthy();
    expect(screen.queryByText("Could not load tasks")).toBeNull();
  });

  // Deckt ab: nur der laufende Task ist markiert; nach dem Abschluss (Cache ohne ihn) sofort nicht mehr
  it("marks only running tasks and drops the mark once they are done", async () => {
    responses["/runs?status=active&limit=100"] = { data: [activeRunDto] };
    await renderCatalog();

    expect(await screen.findByText("Active")).toBeTruthy();
    expect(within(card("Bed Boost")).getByText("Active")).toBeTruthy();
    expect(within(card("Plant Daddy")).queryByText("Active")).toBeNull();

    await act(async () => {
      queryClient.setQueryData(runsKeys.active, []);
      // TanStack meldet Änderungen über notifyManager (setTimeout)
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.getByText("Bed Boost")).toBeTruthy();
    expect(screen.queryByText("Active")).toBeNull();
  });

  it("shows the catalog without marks when the active runs could not be loaded", async () => {
    responses["/runs?status=active&limit=100"] = apiError(500, "internal_error");
    await renderCatalog();

    expect(await screen.findByText("Bed Boost")).toBeTruthy();
    expect(queryClient.getQueryState(runsKeys.active).status).toBe("error");
    expect(screen.queryByText("Active")).toBeNull();
  });
});
