export const getName = (baseName, outline) => {
  return outline ? `${baseName}-line` : `${baseName}-fill`;
};
