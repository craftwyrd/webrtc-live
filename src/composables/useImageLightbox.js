import { onBeforeUnmount, onMounted, ref } from 'vue'
import PhotoSwipeLightbox from 'photoswipe/lightbox'
import 'photoswipe/style.css'
import { useBackClose } from './useBackClose'

/** 单张图片预览，按返回键会关闭预览而不是离开页面 */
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

  const previewing = ref(false)
  useBackClose(previewing, close, { desktop: true })
  lightbox.on('beforeOpen', () => (previewing.value = true))
  lightbox.on('close', () => (previewing.value = false))

  onMounted(() => lightbox.init())
  onBeforeUnmount(() => lightbox.destroy())

  /** @param {{ src: string, width: number, height: number, alt?: string }} image */
  function open(image) {
    lightbox.loadAndOpen(0, [image])
  }

  function close() {
    const { pswp } = lightbox
    // 打开动画期间 PhotoSwipe 不响应关闭，等动画结束再关
    if (pswp?.opener.isOpening) pswp.on('openingAnimationEnd', () => pswp.close())
    else pswp?.close()
  }

  return { open, close }
}
