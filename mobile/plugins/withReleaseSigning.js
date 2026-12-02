/**
 * Config plugin: firma release Android con un keystore passato tramite proprietà Gradle
 * (SCONTRINI_STORE_FILE, SCONTRINI_STORE_PASSWORD, SCONTRINI_KEY_ALIAS, SCONTRINI_KEY_PASSWORD).
 * Il keystore non è mai nel repository: in CI arriva dai Secrets di GitHub.
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const SIGNING = `
        release {
            if (project.hasProperty('SCONTRINI_STORE_FILE')) {
                storeFile file(SCONTRINI_STORE_FILE)
                storePassword SCONTRINI_STORE_PASSWORD
                keyAlias SCONTRINI_KEY_ALIAS
                keyPassword SCONTRINI_KEY_PASSWORD
            }
        }`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let gradle = cfg.modResults.contents;
    if (!gradle.includes('SCONTRINI_STORE_FILE')) {
      gradle = gradle.replace(/signingConfigs\s*\{/, (m) => `${m}${SIGNING}`);
      gradle = gradle.replace(
        /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/,
        "$1signingConfig project.hasProperty('SCONTRINI_STORE_FILE') ? signingConfigs.release : signingConfigs.debug",
      );
    }
    cfg.modResults.contents = gradle;
    return cfg;
  });
};
