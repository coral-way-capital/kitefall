import { protocolVersion } from '../../server/protocol'
import type { ClientMessage, ServerMessage } from '../../server/protocol'

const available = location.protocol === 'https:' || location.protocol === 'http:'
export const onlineAvailable = available
export const path = available ? new URL('./', location.href) : null
const now = () => performance.timeOrigin + performance.now()
export type Network = 'offline' | 'connecting' | 'connected' | 'reconnecting' | 'lost' | 'update'

/** Connect only on request. Keep offline play self-contained, including file URLs. */
export class Connection {
  status: Network = 'offline'
  ping = 0
  private ws?: WebSocket
  private offset = 0
  private samples: { delta: number, rtt: number }[] = []
  private opened = false
  private heartbeat = 0
  private timer = 0
  private attempts = 0
  private lastRx = 0

  constructor(
    readonly receive: (packet: ServerMessage) => void,
    readonly changed: (state: Network) => void,
  ) {}

  time() { return now() + this.offset }

  private change(status: Network) {
    this.status = status
    this.changed(status)
  }

  connect() {
    if (!path || this.ws) return
    window.clearTimeout(this.timer)
    this.change(this.opened ? 'reconnecting' : 'connecting')
    const socketUrl = new URL('ws', path)
    socketUrl.protocol = path.protocol === 'https:' ? 'wss:' : 'ws:'
    let socket: WebSocket
    try { socket = new WebSocket(socketUrl) } catch {
      this.change('lost')
      return
    }
    this.ws = socket
    const sent = now()
    this.timer = window.setTimeout(() => { if (socket === this.ws) socket.close() }, 8500)
    socket.onmessage = event => {
      if (socket !== this.ws) return
      const arrival = now()
      this.lastRx = arrival
      let packet: ServerMessage
      try { packet = JSON.parse(event.data) } catch { return }
      if (packet.type === 'hello') {
        window.clearTimeout(this.timer)
        if (packet.version !== protocolVersion) {
          this.close()
          this.change('update')
          return
        }
        this.attempts = 0
        this.opened = true
        this.samples = []
        this.offset = packet.now - (sent + arrival) / 2
        this.change('connected')
        this.requestPing()
        let pulses = 0
        this.heartbeat = window.setInterval(() => {
          pulses++
          if (now() - this.lastRx > 12000) { socket.close(); return }
          if (pulses < 5 || pulses % 15 === 0) this.requestPing()
        }, 250)
      }
      if (packet.type === 'pong') {
        const rtt = Math.max(0, arrival - packet.at)
        if (rtt > 4000) return
        this.samples.push({ delta: packet.now - (arrival + packet.at) / 2, rtt })
        if (this.samples.length > 10) this.samples.shift()
        const best = this.samples.reduce((a,b) => a.rtt < b.rtt ? a : b)
        this.offset = best.delta
        this.ping = Math.round(rtt)
      }
      this.receive(packet)
    }
    socket.onclose = event => {
      if (socket !== this.ws) return
      this.ws = undefined
      window.clearInterval(this.heartbeat)
      window.clearTimeout(this.timer)
      if (event.code === 4001 || ++this.attempts > (this.opened ? 6 : 2)) {
        this.change('lost')
      } else {
        this.change(this.opened ? 'reconnecting' : 'connecting')
        this.timer = window.setTimeout(() => this.connect(), Math.min(2700, 380 * this.attempts))
      }
    }
  }

  requestPing() { this.send({ type: 'ping', at: now() }) }

  send(message: ClientMessage) {
    if (this.ws?.readyState !== WebSocket.OPEN || this.status !== 'connected') return false
    this.ws.send(JSON.stringify(message))
    return true
  }

  close() {
    window.clearTimeout(this.timer)
    window.clearInterval(this.heartbeat)
    this.ws?.close(1000)
    this.ws = undefined
    this.status = 'offline'
    this.ping = this.attempts = 0
    this.opened = false
  }
}
