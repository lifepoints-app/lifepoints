import fs from "fs";
import path from "path";

// Jeder Text muss in beiden Sprachen vorhanden sein, sonst zeigt die App in Deutsch den englischen Key
const LOCALES = path.join(__dirname, "../../public/locales");
const read = (language, file) => JSON.parse(fs.readFileSync(path.join(LOCALES, language, file), "utf8"));

describe("Übersetzungen", () => {
  it.each(fs.readdirSync(path.join(LOCALES, "en")))("%s hat in de und en dieselben Keys", (file) => {
    expect(Object.keys(read("de", file)).sort()).toEqual(Object.keys(read("en", file)).sort());
  });
});
