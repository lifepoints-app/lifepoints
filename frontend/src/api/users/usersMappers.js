// Backend-UserSummary (GET /users/search, /users/suggestions, /users/:id/following) → Nutzer in Listen
export const mapUserSummary = (user) => ({
  id: user.id,
  name: user.name,
  username: user.username,
  avatar: user.image,
  level: user.level,
  isFollowing: user.isFollowing
});

// Backend-PublicProfile (GET /users/by-username/:name) → Profilform der App (ProfileHeader)
export const mapPublicProfile = (profile) => ({
  ...mapUserSummary(profile),
  description: profile.bio,
  counts: profile.counts
});
