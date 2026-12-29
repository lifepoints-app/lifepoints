import { mapPublicProfile, mapUserSummary } from "./usersMappers";

const summary = {
  id: "user-1",
  name: "Jonas",
  username: "jonas.lp",
  image: "http://localhost:9000/m/avatar.webp",
  level: 4,
  isFollowing: true
};

describe("usersMappers", () => {
  it("maps a UserSummary to a list entry", () => {
    expect(mapUserSummary(summary)).toEqual({
      id: "user-1",
      name: "Jonas",
      username: "jonas.lp",
      avatar: "http://localhost:9000/m/avatar.webp",
      level: 4,
      isFollowing: true
    });
  });

  it("maps a PublicProfile to the profile shape of the app", () => {
    const counts = { followers: 1, following: 2, posts: 3, completedTasks: 4 };
    const profile = mapPublicProfile({ ...summary, bio: "Hallo", streak: 2, counts, createdAt: "2026-12-01" });

    expect(profile).toEqual({ ...mapUserSummary(summary), description: "Hallo", counts });
  });
});
