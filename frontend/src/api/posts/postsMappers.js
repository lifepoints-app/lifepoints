// Backend-PostDto (GET /feed, GET /users/:id/posts, POST /posts) → Form eines Feed-Eintrags (FeedItem)
export const mapPost = (post) => ({
  id: post.id,
  type: "image",
  authorId: post.author.id,
  username: post.author.username || post.author.name,
  // Ohne Benutzernamen gibt es keine Profilseite (user/[username])
  hasProfile: Boolean(post.author.username),
  avatar: post.author.image || undefined,
  description: post.caption,
  // Das Bild gibt es erst, wenn der worker es verarbeitet hat (status "processing" → "published")
  image: post.image?.url ?? null,
  status: post.status,
  likeCount: post.likeCount,
  likedByMe: post.likedByMe,
  taskId: post.task.id,
  taskName: post.task.title,
  taskPoints: post.task.lifepoints,
  // Für „Neu posten“ bei einem versteckten Post: nur in den 24 h nach dem Abschluss möglich
  taskCompletedAt: post.task.completedAt,
  taskRunId: post.task.runId,
  taskIcon: post.task.icon,
  createdAt: post.createdAt
});

// Formular „Post erstellen“ → POST /posts
export const toCreatePostBody = ({ mediaId, taskRunId, caption }) => ({
  mediaId,
  taskRunId,
  caption: caption?.trim() ?? ""
});
