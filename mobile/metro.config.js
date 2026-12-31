const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)
// The game and the grown-up screen are carried as whole pages.
config.resolver.assetExts.push('html')

module.exports = config
