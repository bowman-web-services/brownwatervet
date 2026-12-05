(function () {
  const gpts = [
    {
      id: "benefits",
      label: "Benefits Prep",
      name: "Patriot Pathfinder AI for Veteran Benefits",
      url: "https://chatgpt.com/g/g-676721ad05f481919b1d9f6ab5168b23-patriot-pathfinder-ai-for-veteran-benefits-v1",
      prompt:
        "I need help organizing a VA benefits question. Please help me separate facts, dates, evidence, questions for an accredited representative, and official VA resources."
    },
    {
      id: "caregiver",
      label: "Caregiver Action",
      name: "Veterans VA-AI Navigator By Registered Caretaker",
      url: "https://chatgpt.com/g/g-67701e2aa25081918447542a2c578784-veterans-va-ai-navigator-by-registered-caretaker",
      prompt:
        "I need help organizing a caregiver or family action plan for a veteran. Please help me make a call log, care-gap list, safety concerns, and next questions for VA support."
    }
  ];

  const disclaimer =
    "I am not VA, a VSO, an attorney, or a medical professional. This is not legal, medical, or benefits advice.";

  function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) {
      element.className = className;
    }
    if (text) {
      element.textContent = text;
    }
    return element;
  }

  function selectedGpt(form) {
    const selected = form.querySelector("input[name='gpt-widget-choice']:checked");
    return gpts.find((gpt) => gpt.id === selected.value) || gpts[0];
  }

  async function copyPrompt(text, status) {
    if (!text.trim()) {
      status.textContent = "Add a question first, or open the GPT directly.";
      return false;
    }

    try {
      await navigator.clipboard.writeText(text);
      status.textContent = "Question copied. Paste it into ChatGPT after it opens.";
      return true;
    } catch {
      status.textContent = "Copy did not work in this browser. Select and copy your question before opening ChatGPT.";
      return false;
    }
  }

  function buildWidget() {
    if (document.querySelector(".gpt-widget")) {
      return;
    }

    const wrapper = createElement("section", "gpt-widget");
    wrapper.setAttribute("aria-label", "Ask a veteran GPT");

    const launcher = createElement("button", "gpt-widget-launcher", "Ask a VA GPT");
    launcher.type = "button";
    launcher.setAttribute("aria-expanded", "false");

    const panel = createElement("div", "gpt-widget-panel");
    panel.setAttribute("hidden", "");

    const header = createElement("div", "gpt-widget-header");
    const title = createElement("h2", "", "Ask a veteran GPT");
    const close = createElement("button", "gpt-widget-close", "Close");
    close.type = "button";
    header.append(title, close);

    const intro = createElement(
      "p",
      "gpt-widget-intro",
      "Choose the helper that fits your question. We will copy your question and open the selected GPT in ChatGPT."
    );

    const form = createElement("form", "gpt-widget-form");
    const options = createElement("fieldset", "gpt-widget-options");
    const legend = createElement("legend", "", "Choose a GPT");
    options.append(legend);

    gpts.forEach((gpt, index) => {
      const label = createElement("label", "gpt-widget-option");
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "gpt-widget-choice";
      input.value = gpt.id;
      input.checked = index === 0;

      const content = createElement("span", "");
      const strong = createElement("strong", "", gpt.label);
      const small = createElement("small", "", gpt.name);
      content.append(strong, small);
      label.append(input, content);
      options.append(label);
    });

    const textareaLabel = createElement("label", "gpt-widget-label", "Your question");
    textareaLabel.setAttribute("for", "gpt-widget-question");

    const textarea = createElement("textarea", "gpt-widget-textarea");
    textarea.id = "gpt-widget-question";
    textarea.rows = 5;
    textarea.placeholder =
      "Example: My father is waiting for approved mobility equipment. Help me organize the dates, calls, and next questions.";

    const sample = createElement("button", "gpt-widget-secondary", "Use starter question");
    sample.type = "button";

    const openButton = createElement("button", "gpt-widget-primary", "Copy question and open GPT");
    openButton.type = "submit";

    const openOnly = createElement("a", "gpt-widget-open", "Open selected GPT only");
    openOnly.href = gpts[0].url;
    openOnly.target = "_blank";
    openOnly.rel = "noopener";

    const status = createElement("p", "gpt-widget-status");
    status.setAttribute("aria-live", "polite");

    const note = createElement("p", "gpt-widget-note", disclaimer);

    form.append(options, textareaLabel, textarea, sample, openButton, openOnly, status, note);
    panel.append(header, intro, form);
    wrapper.append(launcher, panel);
    document.body.append(wrapper);

    function toggle(open) {
      panel.toggleAttribute("hidden", !open);
      launcher.setAttribute("aria-expanded", String(open));
      if (open) {
        textarea.focus();
      }
    }

    launcher.addEventListener("click", () => toggle(panel.hasAttribute("hidden")));
    close.addEventListener("click", () => toggle(false));

    form.addEventListener("change", () => {
      openOnly.href = selectedGpt(form).url;
    });

    sample.addEventListener("click", () => {
      const gpt = selectedGpt(form);
      textarea.value = gpt.prompt;
      textarea.focus();
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const gpt = selectedGpt(form);
      openOnly.href = gpt.url;
      await copyPrompt(textarea.value, status);
      window.open(gpt.url, "_blank", "noopener");
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", buildWidget);
  } else {
    buildWidget();
  }
})();
