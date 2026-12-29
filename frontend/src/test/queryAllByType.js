// Findet native Elemente ohne Text und testID (z. B. ActivityIndicator, Farbverlauf) über ihren Typ.
// `type` ist der Name des nativen Elements, als Text oder als Regex.
export const queryAllByType = (element, type) =>
  element.queryAll((node) => (type instanceof RegExp ? type.test(node.type) : node.type === type));
