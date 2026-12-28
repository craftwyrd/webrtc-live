/** 每种提示音依次播放的频率：升调是开麦，降调是闭麦，两声低音是没成功 */
const NOTES = {
  on: [660, 880],
  off: [660, 440],
  failed: [220, 220],
}
const NOTE_SECONDS = 0.11
const VOLUME = 0.12

let context = null

export async function playChime(kind) {
  context ||= new AudioContext()
  await context.resume().catch(() => {})
  NOTES[kind].forEach((frequency, index) => {
    const start = context.currentTime + index * (NOTE_SECONDS + 0.03)
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.frequency.value = frequency
    // 开头和结尾渐变，避免爆音
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(VOLUME, start + 0.01)
    gain.gain.linearRampToValueAtTime(0, start + NOTE_SECONDS)
    oscillator.connect(gain).connect(context.destination)
    oscillator.start(start)
    oscillator.stop(start + NOTE_SECONDS)
  })
}
