import { onBeforeUnmount, onMounted } from 'vue'
import PhotoSwipeLightbox from 'photoswipe/lightbox'
import 'photoswipe/style.css'

/**
 * 单张图片预览。打开时压入一条历史记录，手机上按返回键会关闭预览而不是离开页面
 */
export function useImageLightbox() {
  const lightbox = new PhotoSwipeLightbox({
    pswpModule: () => import('photoswipe'),
    bgOpacity: 0.72,
    showHideAnimationType: 'fade',
    showAnimationDuration: 180,
    hideAnimationDuration: 160,
    initialZoomLevel: 'fit',
    wheelToZoom: true,
    imageClickAction: 'zoom',
    bgClickAction: 'close',
    tapAction(_point, event) {
      if (event.target.closest?.('.pswp__img')) this.element?.classList.toggle('pswp--ui-visible')
      else this.close()
    },
    closeOnVerticalDrag: true,
    pinchToClose: true,
    counter: false,
    arrowPrev: false,
    arrowNext: false,
    zoom: false,
    closeTitle: '关闭图片预览',
    errorMsg: '图片加载失败',
    paddingFn: () => ({ top: 18, right: 18, bottom: 18, left: 18 }),
  })

  let historyActive = false
  let closingFromHistory = false

  lightbox.on('beforeOpen', () => {
    window.history.pushState({ ...window.history.state, imagePreview: true }, '', window.location.href)
    historyActive = true
  })
  lightbox.on('close', () => {
    if (historyActive && !closingFromHistory) {
      historyActive = false
      window.history.back()
    }
    closingFromHistory = false
  })

  function handlePopState() {
    if (!historyActive) return
    historyActive = false
    closingFromHistory = true
    lightbox.pswp?.close()
  }

  onMounted(() => {
    lightbox.init()
    window.addEventListener('popstate', handlePopState)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('popstate', handlePopState)
    historyActive = false
    lightbox.destroy()
  })

  /** @param {{ src: string, width: number, height: number, alt?: string }} image */
  function open(image) {
    lightbox.loadAndOpen(0, [image])
  }

  function close() {
    lightbox.pswp?.close()
  }

  return { open, close }
}
