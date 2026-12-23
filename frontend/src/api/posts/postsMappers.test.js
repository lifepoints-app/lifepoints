import { mapPost, toCreatePostBody } from "./postsMappers";

const postDto = (overrides = {}) => ({
  id: "0190a5c4-0000-7000-8000-000000000001",
  author: {
    id: "user-1",
    name: "Mira",
    username: "mira.lp",
    image: "http://localhost:9000/m/avatar.webp",
    level: 3,
    isFollowing: false
  },
  caption: "Bett gemacht",
  status: "published",
  image: {
    url: "http://localhost:9000/m/post.webp",
    thumbUrl: "http://localhost:9000/m/thumb.webp",
    width: 1080,
    height: 1350
  },
  likeCount: 4,
  likedByMe: false,
  task: {
    id: "0190a5c4-7d1e-7c3a-9b2e-1f2a3b4c5d6e",
    runId: "0190a5c4-0000-7000-8000-0000000000aa",
    title: "Bed Boost",
    icon: "bed",
    lifepoints: 50,
    completedAt: "2026-12-10T08:00:00.000Z"
  },
  createdAt: "2026-12-10T09:00:00.000Z",
  ...overrides
});

describe("postsMappers", () => {
  it("maps a PostDto to the shape of a feed item", () => {
    expect(mapPost(postDto())).toEqual({
      id: "0190a5c4-0000-7000-8000-000000000001",
      type: "image",
      authorId: "user-1",
      hasProfile: true,
      username: "mira.lp",
      avatar: "http://localhost:9000/m/avatar.webp",
      description: "Bett gemacht",
      image: "http://localhost:9000/m/post.webp",
      status: "published",
      likeCount: 4,
      likedByMe: false,
      taskId: "0190a5c4-7d1e-7c3a-9b2e-1f2a3b4c5d6e",
      taskName: "Bed Boost",
      taskPoints: 50,
      taskCompletedAt: "2026-12-10T08:00:00.000Z",
      taskRunId: "0190a5c4-0000-7000-8000-0000000000aa",
      taskIcon: "bed",
      createdAt: "2026-12-10T09:00:00.000Z"
    });
  });

  // Direkt nach POST /posts: Bild noch nicht verarbeitet, Autor ohne Benutzernamen
  it("handles a post without processed image and an author without username", () => {
    const post = mapPost(
      postDto({ status: "processing", image: null, author: { ...postDto().author, username: null, image: null } })
    );
    expect(post).toMatchObject({
      status: "processing",
      image: null,
      username: "Mira",
      hasProfile: false,
      avatar: undefined
    });
  });

  it("builds the body for POST /posts with a trimmed caption", () => {
    expect(toCreatePostBody({ mediaId: "media-1", taskRunId: "run-1", caption: "  Bett gemacht  " })).toEqual({
      mediaId: "media-1",
      taskRunId: "run-1",
      caption: "Bett gemacht"
    });
  });
});
