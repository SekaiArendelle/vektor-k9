import { createRobotServer } from './server.js'

const server = createRobotServer({
  dev: process.argv.includes('--dev'),
  templateFile: new URL('./templates.json', import.meta.url),
  dataDir: new URL('../.data/', import.meta.url),
})
server.listen(3001, '127.0.0.1', () => console.log('Robot server http://localhost:3001'))
