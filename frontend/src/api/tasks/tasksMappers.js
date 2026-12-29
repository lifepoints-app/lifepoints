// Backend-TaskDto (GET /tasks, GET /tasks/:id) → Form, die Katalog, Detail und Store verwenden
export const mapTask = (dto) => ({
  id: dto.id,
  slug: dto.slug,
  title: dto.title,
  description: dto.description,
  category: dto.categories,
  icon: dto.icon,
  image: dto.image,
  substeps: dto.substeps,
  estimatedMinutes: dto.estimatedMinutes,
  lifepoints: dto.lifepoints,
  lp: dto.lifepoints
});

// Task-IDs aus dem Backend sind UUIDs; alles andere (z. B. alte Einträge aus dem entfernten Mock-Katalog)
// geht nie ans Backend
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isServerId = (id) => typeof id === "string" && UUID_RE.test(id);
