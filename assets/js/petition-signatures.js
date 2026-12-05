(function () {
  const endpoint = "/.netlify/functions/petition-signatures";

  function pushEvent(name, params) {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ event: name, ...(params || {}) });
  }

  function getFormData(form) {
    return Object.fromEntries(new FormData(form).entries());
  }

  async function copyShareLink(url) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(url);
      return;
    }

    const field = document.createElement("textarea");
    field.value = url;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.left = "-9999px";
    document.body.appendChild(field);
    field.select();
    document.execCommand("copy");
    field.remove();
  }

  function renderSignatures(list, countEl, signatures, count) {
    if (countEl) {
      countEl.textContent = String(count);
    }

    list.innerHTML = "";
    if (!signatures.length) {
      const empty = document.createElement("li");
      empty.textContent = "Be the first supporter to sign this petition.";
      list.appendChild(empty);
      return;
    }

    signatures.slice(0, 12).forEach((signature) => {
      const item = document.createElement("li");
      const name = document.createElement("strong");
      name.textContent = signature.displayName || "Anonymous supporter";
      item.appendChild(name);

      const details = [signature.location, signature.role].filter(Boolean).join(" - ");
      if (details) {
        const meta = document.createElement("span");
        meta.textContent = ` ${details}`;
        item.appendChild(meta);
      }

      if (signature.message) {
        const quote = document.createElement("p");
        quote.textContent = signature.message;
        item.appendChild(quote);
      }

      list.appendChild(item);
    });
  }

  async function loadSignatures(petitionId, list, countEl) {
    const response = await fetch(`${endpoint}?petitionId=${encodeURIComponent(petitionId)}`, {
      headers: { accept: "application/json" },
    });
    if (!response.ok) {
      throw new Error("Could not load petition signatures.");
    }
    const data = await response.json();
    renderSignatures(list, countEl, data.signatures || [], data.count || 0);
  }

  document.addEventListener("DOMContentLoaded", () => {
    const form = document.getElementById("petition-signature-form");
    const list = document.getElementById("petition-signature-list");
    if (!form || !list) {
      return;
    }

    const petitionId = form.dataset.petitionId || "approved-equipment";
    const status = document.getElementById("petition-signature-status");
    const count = document.getElementById("petition-signature-count");
    const shareButtons = document.querySelectorAll("[data-petition-share-url]");
    const mirrorLinks = document.querySelectorAll("[data-petition-mirror-link]");
    let signingStarted = false;

    pushEvent("petition_page_view", { petition_id: petitionId });

    function trackSigningStart() {
      if (signingStarted) {
        return;
      }
      signingStarted = true;
      pushEvent("petition_signature_start", { petition_id: petitionId });
      pushEvent("petition_signing_start", { petition_id: petitionId });
    }

    loadSignatures(petitionId, list, count).catch(() => {
      status.textContent = "Signature list is temporarily unavailable.";
    });

    form.addEventListener("focusin", trackSigningStart);
    form.addEventListener("change", trackSigningStart);

    shareButtons.forEach((button) => {
      button.addEventListener("click", async () => {
        const shareUrl = button.dataset.petitionShareUrl;
        const shareStatus = document.getElementById("petition-share-status");
        pushEvent("petition_share_click", { petition_id: petitionId, share_url: shareUrl });
        try {
          await copyShareLink(shareUrl);
          if (shareStatus) {
            shareStatus.textContent = "Share link copied.";
          }
        } catch {
          if (shareStatus) {
            shareStatus.textContent = shareUrl;
          }
        }
      });
    });

    mirrorLinks.forEach((link) => {
      link.addEventListener("click", () => {
        pushEvent("petition_outbound_mirror_click", {
          petition_id: petitionId,
          outbound_url: link.href,
        });
      });
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const submit = form.querySelector("button[type='submit']");
      const payload = { ...getFormData(form), petitionId };
      status.textContent = "Adding your signature...";
      if (submit) {
        submit.disabled = true;
      }
      trackSigningStart();

      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Could not add signature.");
        }
        renderSignatures(list, count, data.signatures || [], data.count || 0);
        status.textContent = "Your signature was added. Thank you for helping make this visible.";
        form.reset();
        pushEvent("petition_signature_complete", { petition_id: petitionId });
        if (payload.updatesConsent) {
          pushEvent("petition_email_update_opt_in", { petition_id: petitionId });
        }
      } catch (error) {
        status.textContent = error.message || "Could not add your signature. Please try again.";
      } finally {
        if (submit) {
          submit.disabled = false;
        }
      }
    });
  });
})();
