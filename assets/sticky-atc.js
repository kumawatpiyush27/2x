/*
 * 2X sticky add-to-cart bar.
 *
 * The bar never adds to cart on its own: it presses the real product-form submit button,
 * so product-form.js stays the single source of truth (variant id, quantity, GoKwik selectors,
 * error handling and opening the cart drawer).
 */
if (!customElements.get('sticky-atc')) {
  customElements.define(
    'sticky-atc',
    class StickyAtc extends HTMLElement {
      connectedCallback() {
        // Quick-add modals reuse <product-info>; the bar only belongs on the real product page.
        if (this.closest('quick-add-modal, .quick-add-modal, product-modal')) {
          this.remove();
          return;
        }

        this.sectionId = this.dataset.section;
        this.mainButton = document.getElementById(`ProductSubmitButton-${this.sectionId}`);
        if (!this.mainButton) {
          this.remove();
          return;
        }

        this.button = this.querySelector('.sticky-atc__button');
        this.label = this.querySelector('.sticky-atc__label');
        this.errorEl = this.querySelector('.sticky-atc__error');

        this.onClick = this.onClick.bind(this);
        this.button.addEventListener('click', this.onClick);

        this.syncButton = this.syncButton.bind(this);
        this.buttonObserver = new MutationObserver(this.syncButton);
        this.buttonObserver.observe(this.mainButton, {
          attributes: true,
          attributeFilter: ['disabled', 'aria-disabled', 'class'],
          childList: true,
          characterData: true,
          subtree: true,
        });
        this.syncButton();

        // Visible only once the main button has scrolled out of view above the viewport.
        this.visibilityObserver = new IntersectionObserver(
          ([entry]) => this.setVisible(!entry.isIntersecting && entry.boundingClientRect.top < 0),
          { threshold: 0 }
        );
        this.visibilityObserver.observe(this.mainButton);

        this.setupQuantity();

        this.unsubscribers = [];
        if (typeof subscribe === 'function' && typeof PUB_SUB_EVENTS !== 'undefined') {
          this.unsubscribers.push(subscribe(PUB_SUB_EVENTS.variantChange, this.onVariantChange.bind(this)));
          this.unsubscribers.push(subscribe(PUB_SUB_EVENTS.cartError, this.onCartError.bind(this)));
        }

        document.body.classList.add('has-sticky-atc');
        this.resizeObserver = new ResizeObserver(() => this.updateOffset());
        this.resizeObserver.observe(this);
      }

      disconnectedCallback() {
        this.buttonObserver?.disconnect();
        this.visibilityObserver?.disconnect();
        this.resizeObserver?.disconnect();
        this.unsubscribers?.forEach((unsubscribe) => unsubscribe());
        if (this.mainQtyInput && this.onMainQtyChange) {
          this.mainQtyInput.removeEventListener('change', this.onMainQtyChange);
          this.mainQtyInput.removeEventListener('input', this.onMainQtyChange);
        }
        clearTimeout(this.errorTimer);

        // On a product swap the new bar connects before the old one is removed; leave its state alone.
        if (!document.querySelector('sticky-atc')) {
          document.body.classList.remove('has-sticky-atc', 'sticky-atc-visible');
          document.documentElement.style.removeProperty('--sticky-atc-offset');
        }
      }

      onClick(event) {
        event.preventDefault();
        if (this.button.disabled || this.button.getAttribute('aria-disabled') === 'true') return;
        this.hideError();
        this.mainButton.click();
      }

      syncButton() {
        const main = this.mainButton;
        const disabled = main.hasAttribute('disabled');
        const busy = main.classList.contains('loading');

        this.button.disabled = disabled;
        this.button.classList.toggle('is-loading', busy);
        this.button.setAttribute('aria-busy', String(busy));
        if (main.getAttribute('aria-disabled') === 'true') {
          this.button.setAttribute('aria-disabled', 'true');
        } else {
          this.button.removeAttribute('aria-disabled');
        }

        const textSpan = [...main.querySelectorAll(':scope > span')].find((span) => !span.classList.contains('hidden'));
        const text = textSpan?.textContent.trim();
        if (text && this.label.textContent !== text) this.label.textContent = text;
      }

      setVisible(visible) {
        if (this.isVisible === visible) return;
        this.isVisible = visible;
        this.classList.toggle('is-visible', visible);
        this.toggleAttribute('inert', !visible);
        this.setAttribute('aria-hidden', String(!visible));
        // Derived from every bar: during a product swap the outgoing bar lingers for a moment.
        document.body.classList.toggle('sticky-atc-visible', !!document.querySelector('sticky-atc.is-visible'));
        if (!visible) this.hideError();
      }

      updateOffset() {
        document.documentElement.style.setProperty('--sticky-atc-offset', `${this.offsetHeight}px`);
      }

      setupQuantity() {
        this.qtyWrap = this.querySelector('.sticky-atc__qty');
        if (!this.qtyWrap) return;

        this.mainQtyInput = document.getElementById(`Quantity-${this.sectionId}`);
        if (!this.mainQtyInput) {
          this.qtyWrap.remove();
          this.qtyWrap = null;
          return;
        }

        this.qtyValue = this.qtyWrap.querySelector('.sticky-atc__qty-value');
        this.qtyMinus = this.qtyWrap.querySelector('[data-sa-qty="minus"]');
        this.qtyPlus = this.qtyWrap.querySelector('[data-sa-qty="plus"]');

        this.onMainQtyChange = () => this.renderQuantity();
        this.mainQtyInput.addEventListener('change', this.onMainQtyChange);
        this.mainQtyInput.addEventListener('input', this.onMainQtyChange);

        this.qtyWrap.addEventListener('click', (event) => {
          const button = event.target.closest('[data-sa-qty]');
          if (!button || button.disabled) return;
          // Reuse the main <quantity-input> so min / max / step rules stay in one place.
          const mainQtyButton = this.mainQtyInput
            .closest('quantity-input')
            ?.querySelector(`.quantity__button[name="${button.dataset.saQty}"]`);
          if (mainQtyButton) {
            mainQtyButton.click();
          } else {
            button.dataset.saQty === 'plus' ? this.mainQtyInput.stepUp() : this.mainQtyInput.stepDown();
            this.mainQtyInput.dispatchEvent(new Event('change', { bubbles: true }));
          }
          this.renderQuantity();
        });

        this.renderQuantity();
      }

      renderQuantity() {
        if (!this.qtyWrap) return;
        const value = parseInt(this.mainQtyInput.value, 10) || 1;
        const min = parseInt(this.mainQtyInput.min, 10) || 1;
        const max = parseInt(this.mainQtyInput.max, 10);
        this.qtyValue.textContent = value;
        this.qtyMinus.disabled = value <= min;
        this.qtyPlus.disabled = !Number.isNaN(max) && value >= max;
      }

      onVariantChange({ data: { sectionId, html } = {} } = {}) {
        if (sectionId !== this.sectionId || !html) return;
        // The re-rendered section already contains this bar for the new variant; copy its info block.
        const fresh = html.getElementById(`StickyAtc-Info-${sectionId}`);
        const current = this.querySelector('.sticky-atc__product');
        if (fresh && current) current.innerHTML = fresh.innerHTML;
        this.renderQuantity();
      }

      onCartError({ source, errors, message } = {}) {
        if (source !== 'product-form' || !this.isVisible || !this.errorEl) return;
        const text = typeof errors === 'string' ? errors : message || window.cartStrings?.error;
        if (!text) return;
        this.errorEl.textContent = text;
        this.errorEl.classList.add('is-shown');
        clearTimeout(this.errorTimer);
        this.errorTimer = setTimeout(() => this.hideError(), 5000);
      }

      hideError() {
        if (!this.errorEl) return;
        this.errorEl.classList.remove('is-shown');
        this.errorEl.textContent = '';
      }
    }
  );
}
