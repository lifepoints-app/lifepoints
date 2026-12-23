import { postsKeys } from "./postsOptions";

const updatePages = (data, update) =>
  data?.pages ? { ...data, pages: data.pages.map((page) => ({ ...page, posts: update(page.posts) })) } : data;

// Aktueller Eintrag eines Posts aus einer der geladenen Listen (Feed oder Posts eines Nutzers)
export const findPost = (queryClient, postId) => {
  for (const [, data] of queryClient.getQueriesData({ queryKey: postsKeys.all })) {
    const post = data?.pages?.flatMap((page) => page.posts).find((entry) => entry.id === postId);
    if (post) return post;
  }
  return undefined;
};

// Post in allen geladenen Listen ändern. update: (post) => geänderte Felder
export const updatePost = (queryClient, postId, update) =>
  queryClient.setQueriesData({ queryKey: postsKeys.all }, (data) =>
    updatePages(data, (posts) => posts.map((post) => (post.id === postId ? { ...post, ...update(post) } : post)))
  );

// Gelöschten Post aus allen geladenen Listen nehmen
export const removePost = (queryClient, postId) =>
  queryClient.setQueriesData({ queryKey: postsKeys.all }, (data) =>
    updatePages(data, (posts) => posts.filter((post) => post.id !== postId))
  );

// Alle Posts eines Autors aus dem Feed nehmen (nach dem Entfolgen)
export const removePostsOfAuthor = (queryClient, authorId) =>
  queryClient.setQueryData(postsKeys.feed, (data) =>
    updatePages(data, (posts) => posts.filter((post) => post.authorId !== authorId))
  );
