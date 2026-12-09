if (!customElements.get('gallery-share')) {
  customElements.define(
    'gallery-share',
    class GalleryShare extends HTMLElement {
      constructor() {
        super();
        this.onClick = this.onClick.bind(this);
      }

      connectedCallback() {
        this.button = this.querySelector('button');
        this.message = this.querySelector('.gallery-share__message');
        this.button?.addEventListener('click', this.onClick);
      }

      disconnectedCallback() {
        this.button?.removeEventListener('click', this.onClick);
        clearTimeout(this.messageTimer);
      }

      // Clean product link, plus the variant the shopper currently has selected.
      get shareUrl() {
        const url = new URL(this.dataset.url || window.location.pathname, window.location.origin);
        const variantId = new URLSearchParams(window.location.search).get('variant');
        if (variantId) url.searchParams.set('variant', variantId);
        return url.toString();
      }

      async onClick(event) {
        event.preventDefault();
        event.stopPropagation();
        const url = this.shareUrl;

        if (navigator.share) {
          try {
            await navigator.share({ url, title: this.dataset.title || document.title });
            return;
          } catch (error) {
            // Shopper closed the share sheet: nothing more to do.
            if (error.name === 'AbortError') return;
          }
        }

        this.copyLink(url);
      }

      async copyLink(url) {
        try {
          await navigator.clipboard.writeText(url);
        } catch (error) {
          const input = document.createElement('input');
          input.value = url;
          input.setAttribute('readonly', '');
          input.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
          document.body.appendChild(input);
          input.select();
          const copied = document.execCommand('copy');
          input.remove();
          if (!copied) return;
        }
        this.showMessage(this.dataset.copiedMessage || window.accessibilityStrings?.shareSuccess || '');
      }

      showMessage(text) {
        if (!this.message || !text) return;
        this.message.textContent = text;
        this.message.hidden = false;
        clearTimeout(this.messageTimer);
        this.messageTimer = setTimeout(() => {
          this.message.hidden = true;
          this.message.textContent = '';
        }, 2500);
      }
    }
  );
}
