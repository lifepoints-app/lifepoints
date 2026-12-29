// Macht aus einem Task aus GET /tasks (mapTask: { id, lifepoints, category: [] }) einen Snapshot für den Store.
// `lp` ist nur die angezeigte Basispunktzahl; die tatsächlichen Punkte vergibt der Server.
export const normalizeTask = (task) => {
  if (!task || typeof task !== "object") return null;

  const id = task._id ?? task.id;
  if (id === undefined || id === null) return null;

  const lp = Number(task.lp ?? task.lifepoints ?? 0) || 0;
  const category = Array.isArray(task.category) ? task.category[0] : task.category;

  return {
    id,
    title: task.title,
    description: task.description,
    category,
    icon: task.icon,
    lp
  };
};
