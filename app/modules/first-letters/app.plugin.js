const { withMainApplication } = require("expo/config-plugins");

const LIST = "PackageList(this).packages.apply {";
const ADD = "add(0, expo.modules.firstletters.FirstLettersPackage())";

function addPackageFirst(source) {
  if (source.includes(ADD)) return source;
  if (source.split(LIST).length !== 2) {
    throw new Error(`first-letters: MainApplication no longer has one "${LIST}"`);
  }
  return source.replace(LIST, `${LIST}\n          ${ADD}`);
}

module.exports = (config) =>
  withMainApplication(config, (main) => {
    main.modResults.contents = addPackageFirst(main.modResults.contents);
    return main;
  });
module.exports.addPackageFirst = addPackageFirst;
