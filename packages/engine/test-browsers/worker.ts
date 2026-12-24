import { measureEventsPerSecond } from '../bench/measure'
import { goldenHash } from '../test/golden'

self.onmessage = (message: MessageEvent<string>) => {
  self.postMessage(message.data === 'hash' ? goldenHash() : measureEventsPerSecond(5).eventsPerSecond)
}
