/* global jest */
// Manueller Mock für Tests (aktiviert in jest.setup.js)
export const authClient = {
  signIn: { email: jest.fn().mockResolvedValue({ data: {}, error: null }) },
  signUp: { email: jest.fn().mockResolvedValue({ data: {}, error: null }) },
  signOut: jest.fn().mockResolvedValue({ data: {}, error: null }),
  getSession: jest.fn().mockResolvedValue({ data: null, error: null }),
  useSession: jest.fn(() => ({ data: null, isPending: false })),
  sendVerificationEmail: jest.fn().mockResolvedValue({ data: {}, error: null }),
  requestPasswordReset: jest.fn().mockResolvedValue({ data: {}, error: null }),
  resetPassword: jest.fn().mockResolvedValue({ data: {}, error: null }),
  changePassword: jest.fn().mockResolvedValue({ data: {}, error: null }),
  deleteUser: jest.fn().mockResolvedValue({ data: {}, error: null }),
  getCookie: jest.fn().mockResolvedValue("")
};

export const appLink = jest.fn((path) => `lifepoints://${path.replace(/^\//, "")}`);
export const authHeaders = jest.fn().mockResolvedValue({});
export const authCredentials = "omit";
// Echte Zuordnung statt fester Meldung, damit Tests eine falsche Meldung zum Fehlercode bemerken.
// Erst beim Aufruf laden: der echte better-auth-Client wird nur in Tests mit Auth-Fehlern gebraucht.
export const authErrorKey = (error) => jest.requireActual("../authClient").authErrorKey(error);
