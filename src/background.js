import {favicon,clearIcons} from './favicons.js'
import {startWorker} from './lib/worker.js'

startWorker(globalThis.browser ?? chrome,{clearIcons,favicon})
