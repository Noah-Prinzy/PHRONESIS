// The shared package lives beside this app in the monorepo; Metro needs to watch it wherever its
// link really points (Windows builds run from a short mapped drive to stay under 260 characters).
const fs = require('fs')
const path = require('path')
const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)
const shared = fs.realpathSync(path.resolve(__dirname, 'node_modules/@phronesis/shared'))
config.watchFolders = [...(config.watchFolders ?? []), shared]

module.exports = config
