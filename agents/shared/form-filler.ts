import path from "node:path";
import type { Locator, Page } from "playwright";
import { resolveAnswer } from "@/agents/shared/answers";
import type {
  AnswerContext,
  AutomationProfile,
  EffectiveAutomationConfig,
  FieldMeta,
  FillFieldsResult,
  ResolvedAnswer,
} from "@/lib/automation/types";
import type { RunLogger } from "@/lib/automation/logger";

type FillVisibleFieldsOptions = {
  scope?: Locator | Page;
  answerContext?: AnswerContext;
};

export async function uploadResume(page: Page | Locator, filePath: string, logger: RunLogger) {
  const absolutePath = path.isAbsolute(filePath) ? filePath : path.resolve(process.cwd(), filePath);
  const inputs = page.locator('input[type="file"]');
  const count = await inputs.count();

  if (count === 0) {
    await logger.warn("resume", "No resume upload field was found.");
    return false;
  }

  for (let index = 0; index < count; index += 1) {
    const input = inputs.nth(index);
    const meta = await inspectField(input);
    if (!meta?.visible || meta.disabled) {
      continue;
    }

    await input.setInputFiles(absolutePath);
    await logger.info("resume", `Resume uploaded from ${absolutePath}.`);
    return true;
  }

  await logger.warn("resume", "Resume upload fields were present but not visible.");
  return false;
}

export async function fillVisibleFields(
  page: Page,
  profile: AutomationProfile,
  config: EffectiveAutomationConfig,
  logger: RunLogger,
  options: FillVisibleFieldsOptions = {},
) {
  const scope = options.scope ?? page;
  const fields = scope.locator("input, textarea, select");
  const total = await fields.count();
  const result: FillFieldsResult = {
    answers: [],
    unresolvedRequired: [],
    unresolvedOptional: [],
  };
  const processedChoices = new Set<string>();

  for (let index = 0; index < total; index += 1) {
    const field = fields.nth(index);
    const meta = await inspectField(field);

    if (!meta || !meta.visible || meta.disabled || meta.type === "hidden" || meta.type === "file") {
      continue;
    }

    const groupKey = `${meta.type}:${meta.name || meta.id || normalizePrompt(meta.prompt)}`;
    if ((meta.type === "checkbox" || meta.type === "radio") && processedChoices.has(groupKey)) {
      continue;
    }

    if (hasValue(meta)) {
      if (meta.type === "checkbox" || meta.type === "radio") {
        processedChoices.add(groupKey);
      }
      continue;
    }

    const resolved = resolveAnswer(meta.prompt, profile, config, meta, options.answerContext);
    const filled = resolved ? await fillField(scope, field, meta, resolved, groupKey) : false;
    if (filled && resolved) {
      result.answers.push({
        questionText: resolved.questionText,
        answerText: resolved.value,
        answerType: resolved.answerType,
      });
      await logger.info("answer", `Filled: ${resolved.questionText}`);
      if (meta.type === "checkbox" || meta.type === "radio") {
        processedChoices.add(groupKey);
      }
      continue;
    }

    if (meta.type === "checkbox" || meta.type === "radio") {
      processedChoices.add(groupKey);
    }

    const prompt = normalizePrompt(meta.prompt);
    if (!prompt || ignorablePrompt(prompt)) {
      continue;
    }

    if (meta.required) {
      result.unresolvedRequired.push(prompt);
    } else {
      result.unresolvedOptional.push(prompt);
    }
  }

  return {
    answers: dedupeAnswers(result.answers),
    unresolvedRequired: dedupeStrings(result.unresolvedRequired),
    unresolvedOptional: dedupeStrings(result.unresolvedOptional),
  };
}

export async function clickByText(page: Page | Locator, labels: string[]) {
  for (const label of labels) {
    const locator = page.getByRole("button", { name: new RegExp(escapeRegex(label), "i") }).first();
    if (await locator.count()) {
      await locator.click();
      return label;
    }
  }

  for (const label of labels) {
    const locator = page.getByText(new RegExp(escapeRegex(label), "i")).first();
    if (await locator.count()) {
      await locator.click();
      return label;
    }
  }

  return null;
}

export async function existsButton(page: Page | Locator, labels: string[]) {
  for (const label of labels) {
    const locator = page.getByRole("button", { name: new RegExp(escapeRegex(label), "i") }).first();
    if (await locator.count()) {
      return true;
    }
  }

  return false;
}

async function inspectField(field: Locator) {
  return field.evaluate((element) => {
    const htmlElement = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
    const id = htmlElement.getAttribute("id");
    const ariaLabel = htmlElement.getAttribute("aria-label") ?? "";
    const name = htmlElement.getAttribute("name") ?? "";
    const placeholder = htmlElement.getAttribute("placeholder") ?? "";
    const closestLabel = htmlElement.closest("label")?.textContent ?? "";
    const explicitLabel = id ? document.querySelector(`label[for="${id}"]`)?.textContent ?? "" : "";
    const describedBy = Array.from(htmlElement.getAttribute("aria-describedby")?.split(/\s+/) ?? [])
      .map((value) => document.getElementById(value)?.textContent?.trim() ?? "")
      .filter(Boolean)
      .join(" ");
    const fieldsetLegend = htmlElement.closest("fieldset")?.querySelector("legend")?.textContent ?? "";

    const options =
      htmlElement.tagName.toLowerCase() === "select"
        ? Array.from((htmlElement as HTMLSelectElement).options).map((option) => option.textContent?.trim() ?? "")
        : [];

    return {
      visible: !!(htmlElement.offsetWidth || htmlElement.offsetHeight || htmlElement.getClientRects().length),
      disabled: htmlElement.hasAttribute("disabled"),
      type: "type" in htmlElement ? htmlElement.type : "",
      tagName: htmlElement.tagName.toLowerCase(),
      required: htmlElement.required || htmlElement.getAttribute("aria-required") === "true",
      value: "value" in htmlElement ? htmlElement.value ?? "" : "",
      checked: "checked" in htmlElement ? Boolean(htmlElement.checked) : false,
      name,
      id: id ?? "",
      options,
      prompt: [ariaLabel, name, placeholder, closestLabel, explicitLabel, fieldsetLegend, describedBy]
        .filter(Boolean)
        .join(" | "),
    };
  }) as Promise<FieldMeta>;
}

async function fillField(
  scope: Locator | Page,
  field: Locator,
  meta: FieldMeta,
  resolved: ResolvedAnswer,
  groupKey: string,
) {
  if (meta.tagName === "select") {
    const match = findBestOption(meta.options, resolved.value);
    if (!match) {
      return false;
    }

    await field.selectOption({ label: match });
    return true;
  }

  if (meta.type === "checkbox" || meta.type === "radio") {
    return await fillChoiceField(scope, field, meta, resolved, groupKey);
  }

  await field.fill(resolved.value);
  return true;
}

async function fillChoiceField(
  scope: Locator | Page,
  field: Locator,
  meta: FieldMeta,
  resolved: ResolvedAnswer,
  groupKey: string,
) {
  const candidates = await resolveChoiceCandidates(scope, field, meta, groupKey);
  const wantsTrue = normalizeBoolean(resolved.value);
  const normalizedAnswer = normalizeText(resolved.value);
  const requestedOptions = splitChoiceValues(resolved.value).map(normalizeText).filter(Boolean);

  if (meta.type === "checkbox" && wantsTrue === null && requestedOptions.length > 0) {
    let matched = 0;
    for (const candidate of candidates) {
      const optionText = normalizeText(await readChoiceText(candidate));
      if (!optionText) {
        continue;
      }

      if (requestedOptions.some((option) => optionText.includes(option) || option.includes(optionText))) {
        await setChoice(candidate);
        matched += 1;
      }
    }

    return matched > 0;
  }

  for (const candidate of candidates) {
    const optionText = normalizeText(await readChoiceText(candidate));
    if (!optionText) {
      continue;
    }

    if (wantsTrue !== null) {
      const positive = looksPositiveChoice(optionText);
      const negative = looksNegativeChoice(optionText);
      if ((wantsTrue && positive) || (!wantsTrue && negative)) {
        await setChoice(candidate);
        return true;
      }
    }

    if (optionText.includes(normalizedAnswer) || normalizedAnswer.includes(optionText)) {
      await setChoice(candidate);
      return true;
    }
  }

  return false;
}

async function resolveChoiceCandidates(scope: Locator | Page, field: Locator, meta: FieldMeta, groupKey: string) {
  const selectors = new Set<string>();
  if (meta.name) {
    selectors.add(`input[type="${meta.type}"][name="${escapeAttribute(meta.name)}"]`);
  }
  if (meta.id) {
    selectors.add(`input[type="${meta.type}"]#${escapeCssId(meta.id)}`);
  }
  selectors.add(`input[type="${meta.type}"]`);

  for (const selector of selectors) {
    const locator = scope.locator(selector);
    const count = await locator.count();
    if (count === 0) {
      continue;
    }

    const matches: Locator[] = [];
    for (let index = 0; index < count; index += 1) {
      const candidate = locator.nth(index);
      const candidateMeta = await inspectField(candidate);
      if (!candidateMeta || !candidateMeta.visible || candidateMeta.disabled) {
        continue;
      }

      const candidateKey = `${candidateMeta.type}:${candidateMeta.name || candidateMeta.id || normalizePrompt(candidateMeta.prompt)}`;
      if (candidateKey === groupKey) {
        matches.push(candidate);
      }
    }

    if (matches.length > 0) {
      return matches;
    }
  }

  return [field];
}

async function setChoice(field: Locator) {
  try {
    await field.check({ force: true });
    return;
  } catch {
    await field.evaluate((element) => {
      const input = element as HTMLInputElement;
      input.checked = true;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      input.click();
    });
  }
}

async function readChoiceText(field: Locator) {
  return (
    (await field.evaluate((element) => {
      const htmlElement = element as HTMLInputElement;
      const id = htmlElement.getAttribute("id");
      const label = id ? document.querySelector(`label[for="${id}"]`)?.textContent ?? "" : "";
      return [htmlElement.value, label, htmlElement.closest("label")?.textContent ?? ""].join(" ");
    })) ?? ""
  ).toLowerCase();
}

function hasValue(meta: FieldMeta) {
  if (meta.type === "checkbox" || meta.type === "radio") {
    return meta.checked;
  }

  return meta.value.trim().length > 0;
}

function findBestOption(options: string[], value: string) {
  const normalized = normalizeText(value);
  return options.find((option) => normalizeText(option) === normalized)
    ?? options.find((option) => normalizeText(option).includes(normalized))
    ?? options.find((option) => normalized.includes(normalizeText(option)));
}

function normalizeBoolean(value: string) {
  const normalized = normalizeText(value);
  if (["yes", "true", "si", "sí", "authorized", "available"].includes(normalized)) {
    return true;
  }
  if (["no", "false", "not authorized", "no sponsorship"].includes(normalized)) {
    return false;
  }
  return null;
}

function looksPositiveChoice(text: string) {
  return ["yes", "si", "sí", "authorized", "available", "accept", "agree"].some((token) => text.includes(token));
}

function looksNegativeChoice(text: string) {
  return ["no", "not", "decline"].some((token) => text.includes(token));
}

function normalizePrompt(prompt: string) {
  return prompt.replace(/\s+/g, " ").trim();
}

function ignorablePrompt(prompt: string) {
  const text = prompt.toLowerCase();
  return (
    ["search", "buscar", "optional", "opcional"].includes(text) ||
    text.includes("search jobs") ||
    text.includes("buscar trabajos") ||
    text.includes("growth hacking") ||
    text.includes("backend...")
  );
}

function dedupeAnswers(answers: FillFieldsResult["answers"]) {
  const seen = new Set<string>();
  return answers.filter((item) => {
    const key = `${item.questionText}:${item.answerText}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function dedupeStrings(values: string[]) {
  return [...new Set(values)];
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeText(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function splitChoiceValues(value: string) {
  return value.split(/[|,;]+/).map((item) => item.trim()).filter(Boolean);
}

function escapeAttribute(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function escapeCssId(value: string) {
  return value.replace(/([ !"#$%&'()*+,./:;<=>?@[\\\]^`{|}~])/g, "\\$1");
}
