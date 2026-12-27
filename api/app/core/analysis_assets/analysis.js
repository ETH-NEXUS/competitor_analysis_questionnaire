'use strict';
const data = JSON.parse(document.getElementById('analysis-data').textContent);
data.questions.filter(question => !question.legacy).forEach((question, index) => { question.number = index + 1; });
const provider = document.getElementById('provider');
const scope = document.getElementById('scope');
const mode = document.getElementById('mode');
const presentation = document.getElementById('presentation');
const outreach = document.getElementById('outreach');
const products = document.getElementById('products');
const charts = document.getElementById('charts');
const providers = document.getElementById('providers');
const submissions = document.getElementById('submissions');
const submissionsTab = document.getElementById('submissions-tab');
const submissionsBadge = document.getElementById('submissions-badge');
const submissionsSeenKey = `questionnaire-analysis-seen-submissions-v1:${data.viewer_id}`;
const newestSubmissionId = () => data.submissions.reduce((latest, row) => Math.max(latest, row.id), 0);
let lastSeenSubmissionId = newestSubmissionId();
try {
  const stored = localStorage.getItem(submissionsSeenKey);
  if (stored !== null && /^\d+$/.test(stored) && Number.isSafeInteger(Number(stored))) lastSeenSubmissionId = Number(stored);
  else localStorage.setItem(submissionsSeenKey, String(lastSeenSubmissionId));
} catch { /* Browser storage may be unavailable. The dashboard still works. */ }
function updateSubmissionBadge() {
  const count = data.submissions.filter(row => row.id > lastSeenSubmissionId).length;
  submissionsBadge.hidden = count === 0;
  submissionsBadge.textContent = count > 99 ? '99+' : String(count);
  submissionsBadge.setAttribute('aria-label', `${count} new ${count === 1 ? 'submission' : 'submissions'}`);
  submissionsTab.title = count ? `${count} new since you last opened Submissions in this browser` : 'No new submissions since you last opened this tab in this browser';
}
function markSubmissionsSeen() {
  lastSeenSubmissionId = Math.max(lastSeenSubmissionId, newestSubmissionId());
  try { localStorage.setItem(submissionsSeenKey, String(lastSeenSubmissionId)); } catch { /* Keep the count for this page. */ }
  updateSubmissionBadge();
}
const groupingUrl = document.getElementById('grouping-url').dataset.url;
const deleteUrl = document.getElementById('delete-url').dataset.url;
const vendorUrl = document.getElementById('vendor-url').dataset.url;
const openOverviewRows = new Set();
const openFindingSections = new Set();
let findingScope = '';
const csrfToken = document.querySelector('#grouping-security input[name=csrfmiddlewaretoken]').value;
const productFilters = { function: '', specialty: '', source: '' };
const openEditors = new Set();
let activeTab = 'presentation';
const selectedSubmissionIds = new Set();
let outreachSearch = '';
let outreachFilter = 'all';
let outreachCategory = 'all';
const node = (tag, text, className) => {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (className) el.className = className;
  return el;
};
function askInvitationSender(vendor) {
  const dialog = document.getElementById('invitation-dialog');
  const form = document.getElementById('invitation-form');
  const input = document.getElementById('invitation-sender');
  document.getElementById('invitation-vendor').textContent = vendor.provider;
  input.value = vendor.invitation_sent_by || '';
  return new Promise(resolve => {
    let sender = null;
    const submit = event => {
      event.preventDefault();
      if (!input.value.trim()) { input.setCustomValidity('Enter who sent the invitation.'); input.reportValidity(); return; }
      sender = input.value.trim(); dialog.close();
    };
    const cancel = () => dialog.close();
    const close = () => {
      form.removeEventListener('submit', submit);
      document.getElementById('invitation-cancel').removeEventListener('click', cancel);
      resolve(sender);
    };
    input.oninput = () => input.setCustomValidity('');
    input.setCustomValidity('');
    form.addEventListener('submit', submit);
    document.getElementById('invitation-cancel').addEventListener('click', cancel);
    dialog.addEventListener('close', close, { once: true });
    dialog.showModal(); input.focus();
  });
}
const localDateTime = value => {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const pdfForm = document.getElementById('pdf-import-form');
const pdfFile = document.getElementById('pdf-import-file');
const pdfPreview = document.getElementById('pdf-import-preview');
const pdfStatus = document.getElementById('pdf-import-status');
const pdfPreviewButton = document.getElementById('pdf-preview-button');
let readAnswerOverrides = null;
pdfFile.addEventListener('change', () => { readAnswerOverrides = null; pdfPreview.hidden = true; pdfPreview.replaceChildren(); pdfStatus.textContent = ''; });
async function sendPdf(action) {
  const payload = new FormData(pdfForm); payload.set('action', action);
  const overrides = action === 'import' ? readAnswerOverrides?.() : null;
  if (overrides) payload.set('answer_overrides', JSON.stringify(overrides));
  const response = await fetch(pdfForm.dataset.url, {
    method: 'POST', credentials: 'same-origin', headers: { 'X-CSRFToken': csrfToken }, body: payload,
  });
  const result = await response.json().catch(() => ({ error: 'The PDF could not be uploaded. Please try again.' }));
  if (!response.ok) throw new Error(result.error || 'The PDF could not be uploaded.');
  return result;
}
function correctionText(parent, title, value = '', { multiline = false, maxLength = 20000 } = {}) {
  const label = node('label', title); const input = node(multiline ? 'textarea' : 'input');
  input.value = value; input.maxLength = maxLength;
  if (multiline) input.rows = 3;
  label.append(input); parent.append(label); return input;
}
function correctionChoices(parent, title, choices, selected = [], single = false) {
  if (single) {
    const label = node('label', title); const select = node('select');
    const blank = node('option', 'Not answered'); blank.value = ''; select.append(blank);
    for (const [value, title] of choices) { const option = node('option', title); option.value = value; select.append(option); }
    select.value = selected[0] || ''; label.append(select); parent.append(label);
    return () => select.value ? [select.value] : [];
  }
  const group = node('fieldset', undefined, 'pdf-choice-group'); group.append(node('legend', title));
  const inputs = choices.map(([value, title]) => {
    const label = node('label', undefined, 'pdf-scope'); const input = node('input');
    input.type = 'checkbox'; input.value = value; input.checked = selected.includes(value);
    label.append(input, node('span', title)); group.append(label); return input;
  });
  parent.append(group); return () => inputs.filter(input => input.checked).map(input => input.value);
}
function correctionList(parent, title, initial, build, max = 100) {
  const container = node('div'); container.append(node('h4', title));
  const entries = new Map(); const add = node('button', `Add ${title.toLowerCase()}`); add.type = 'button';
  function append(value = {}) {
    if (entries.size >= max) return;
    const row = node('fieldset', undefined, 'pdf-correction-entry');
    const read = build(row, value); const remove = node('button', 'Remove'); remove.type = 'button';
    remove.addEventListener('click', () => { entries.delete(row); row.remove(); add.disabled = false; });
    row.append(remove); container.insertBefore(row, add); entries.set(row, read); add.disabled = entries.size >= max;
  }
  add.addEventListener('click', () => append()); container.append(add); parent.append(container);
  for (const item of initial || []) append(item);
  return () => [...entries.values()].map(read => read());
}
const correctionStrings = input => input.value.split('\n').map(value => value.trim()).filter(Boolean);
const namedChoices = values => values.map(value => [value, value]);
function productCorrection(parent, product) {
  const name = correctionText(parent, 'Product / module name', product.name, { maxLength: 2000 });
  const description = correctionText(parent, 'Brief description', product.description, { multiline: true });
  const source = correctionChoices(parent, 'Developed by', [['0', 'Your company'], ['1', 'Third-party / partner']], [product.source], true);
  const standalone = correctionChoices(parent, 'Can be purchased and operated independently', [['yes', 'Yes']], product.standalone ? ['yes'] : []);
  return () => ({ name: name.value.trim(), description: description.value.trim(), source: source()[0] || '', standalone: standalone().includes('yes') });
}
function offeringCorrection(parent, offering, definitions) {
  const kind = correctionChoices(parent, 'Product type', [['core', 'Core CIS platform'], ['integration', 'External integration'], ['function', 'Specialized function']], [offering.kind || 'core'], true);
  const name = correctionText(parent, 'Product / function name', offering.name, { maxLength: 200 });
  const description = correctionText(parent, 'What it does', offering.description, { multiline: true, maxLength: 2000 });
  const developer = correctionText(parent, 'Third-party company', offering.developer, { maxLength: 200 });
  const functions = correctionChoices(parent, 'Functional areas', namedChoices(definitions.clinicalCapabilities.options), offering.functions);
  const specialties = correctionChoices(parent, 'Specialties', namedChoices(definitions.specialties.options), offering.specialties);
  const others = correctionText(parent, 'Additional functions (one per line)', offering.other_functions?.join('\n'), { multiline: true });
  const otherSpecialties = correctionText(parent, 'Additional specialties (one per line)', offering.other_specialties?.join('\n'), { multiline: true });
  const flags = correctionChoices(parent, 'Product availability', [['all_specialties', 'Across specialties'], ['standalone', 'Standalone purchase'], ['category_b', 'Specialized solution / category B']], ['all_specialties', 'standalone', 'category_b'].filter(key => offering[key]));
  const purposes = correctionText(parent, 'Integration type / purpose (one per line)', offering.purposes?.join('\n'), { multiline: true });
  const purposeOther = correctionText(parent, 'Other integration purpose', offering.purpose_other, { maxLength: 200 });
  const relationship = correctionChoices(parent, 'Relationship to a hospital-wide CIS', [['either', 'Independent or integrated'], ['independent', 'Independent'], ['integration', 'Integration required; no specific CIS'], ['specific', 'Requires a specific CIS'], ['none', 'Does not integrate'], ['other', 'Other']], [offering.cis_relationship], true);
  const relationshipOther = correctionText(parent, 'Other CIS relationship', offering.cis_relationship_other, { maxLength: 200 });
  const workflow = offering.workflow || {};
  const reused = correctionChoices(parent, 'Connected CIS data reused', [['patient', 'Patient details'], ['medication', 'Medication data'], ['lab', 'Laboratory results'], ['other', 'Other'], ['none', 'None of these'], ['unknown', 'Not sure']], workflow.reused_data);
  const reusedOther = correctionText(parent, 'Other data reused', workflow.other_reused_data, { maxLength: 200 });
  const writeBack = correctionChoices(parent, 'Connected CIS write-back', [['automatic', 'Automatically'], ['user_action', 'After a user action'], ['manual', 'Manual transfer / duplicate entry'], ['none', 'No write-back'], ['unknown', 'Not sure / not applicable']], [workflow.write_back], true);
  const separateApp = correctionChoices(parent, 'Separate application', [['embedded', 'Embedded in the CIS'], ['sso', 'Separate, with single sign-on'], ['separate_login', 'Separate, with separate sign-in'], ['unknown', 'Not sure']], [workflow.separate_app], true);
  const context = correctionChoices(parent, 'Patient context', [['automatic', 'Automatically transferred'], ['manual', 'User selects patient again'], ['none', 'No context transferred'], ['unknown', 'Not sure']], [workflow.patient_context], true);
  const steps = correctionText(parent, 'Manual workflow steps', workflow.manual_steps, { multiline: true, maxLength: 2000 });
  return () => ({
    kind: kind()[0] || 'core', name: name.value.trim(), description: description.value.trim(), source: kind()[0] === 'integration' ? 'partner' : 'native', developer: developer.value.trim(),
    functions: functions(), specialties: specialties(), other_functions: correctionStrings(others), other_specialties: correctionStrings(otherSpecialties),
    all_specialties: flags().includes('all_specialties'), standalone: flags().includes('standalone'), category_b: flags().includes('category_b'),
    purposes: correctionStrings(purposes), purpose_other: purposeOther.value.trim(), cis_relationship: relationship()[0] || '', cis_relationship_other: relationshipOther.value.trim(), cis_integration: offering.cis_integration || '',
    workflow: { reused_data: reused(), other_reused_data: reusedOther.value.trim(), write_back: writeBack()[0] || '', separate_app: separateApp()[0] || '', patient_context: context()[0] || '', manual_steps: steps.value.trim() },
  });
}
function eventCorrection(parent, event) {
  const title = correctionChoices(parent, 'Event', namedChoices(['Digital Health Projectathon', 'IHE Connectathon', 'Other']), [event.event], true);
  const other = correctionText(parent, 'Other event', event.event_other, { maxLength: 200 });
  const year = correctionText(parent, 'Year', event.year, { maxLength: 4 });
  const profiles = correctionText(parent, 'Tested profiles / use cases', event.profiles, { multiline: true, maxLength: 2000 });
  const outcome = correctionChoices(parent, 'Outcome', namedChoices(['Successful', 'Partially successful', 'Unsuccessful', 'No formal result', 'Other']), [event.outcome], true);
  const outcomeOther = correctionText(parent, 'Other outcome', event.outcome_other, { maxLength: 200 });
  return () => ({ event: title()[0] || '', event_other: other.value.trim(), year: year.value.trim(), profiles: profiles.value.trim(), outcome: outcome()[0] || '', outcome_other: outcomeOther.value.trim() });
}
function genericCorrection(parent, id, definition, answer, definitions) {
  if (definition.kind === 'text') {
    const text = correctionText(parent, 'Answer', answer.text || answer.readable_answer?.join('\n'), { multiline: true });
    return () => ({ text: text.value.trim() });
  }
  const notes = correctionText(parent, 'Additional information / source of the separate reply', answer.text, { multiline: true });
  if (definition.kind === 'offerings') {
    const offerings = correctionList(parent, 'Product / function', answer.offerings, (row, value) => offeringCorrection(row, value, definitions));
    return () => ({ offerings: offerings(), text: notes.value.trim() });
  }
  if (['costs', 'capabilities'].includes(definition.kind)) {
    const rows = new Map();
    for (const [index, title] of definition.options.entries()) {
      const key = String(index); const group = node('fieldset', undefined, 'pdf-correction-entry'); group.append(node('legend', title));
      const row = answer.rows?.[key] || {};
      if (definition.kind === 'costs') {
        const cost = correctionChoices(group, 'Classification', ['Included', 'One-time additional', 'Recurring additional', 'Depends on scope/contract', 'Not applicable'].map((label, i) => [String(i), label]), [row.cost], true);
        const billing = correctionText(group, 'Charged per (for additional costs)', row.billing_unit);
        rows.set(key, () => ({ cost: cost()[0] || '', billing_unit: billing.value.trim() }));
      } else {
        const provided = correctionChoices(group, 'Provided', [['yes', 'Yes'], ['no', 'No']], [row.provided], true);
        const products = correctionList(group, 'Product / module', answer.products?.[key], productCorrection);
        rows.set(key, () => ({ provided: provided()[0] || '', products: products() }));
      }
      parent.append(group);
    }
    return () => {
      const values = [...rows].map(([key, read]) => [key, read()]);
      return { text: notes.value.trim(), rows: Object.fromEntries(values.map(([key, row]) => [key, definition.kind === 'costs' ? row : { provided: row.provided }])), products: Object.fromEntries(values.filter(([, row]) => row.provided === 'yes').map(([key, row]) => [key, row.products])) };
    };
  }
  const selected = correctionChoices(parent, 'Answer', definition.options.map((title, index) => [String(index), title]), answer.selected, definition.kind === 'single');
  const details = new Map();
  definition.options.forEach((title, index) => { details.set(String(index), correctionText(parent, `${title} — details (optional)`, answer.details?.[index])); });
  const otherItems = correctionText(parent, 'Other answers (one per line, when Other is selected)', answer.other_items?.join('\n'), { multiline: true });
  const certificates = new Map();
  if (id === 'certifications') {
    for (let index = 0; index < 7; index++) {
      const key = String(index); const group = node('fieldset', undefined, 'pdf-correction-entry'); group.append(node('legend', definition.options[index]));
      const entry = answer.certification_details?.[key] || {};
      const name = correctionText(group, 'Certificate / attestation name', entry.name, { maxLength: 200 });
      const scopes = correctionChoices(group, 'Scope', [['organization', 'Organization'], ['solution', 'Solution or product'], ['other', 'Other']], entry.scopes);
      const other = correctionText(group, 'Other scope', entry.scope_other, { maxLength: 200 });
      const until = correctionText(group, 'Valid until (year)', entry.valid_until, { maxLength: 4 });
      certificates.set(key, () => ({ name: name.value.trim(), scopes: scopes(), scope_other: other.value.trim(), valid_until: until.value.trim() })); parent.append(group);
    }
  }
  const events = id === 'interoperabilityTesting' ? correctionList(parent, 'Testing event (when Yes is selected)', answer.testing_events, eventCorrection, 30) : null;
  const requirements = id === 'requirements' ? correctionChoices(parent, 'What is required (when No is selected)', ['Integration with CIS/HIS', 'Integration with patient administration/ADT', 'Identity/SSO integration', 'Other clinical-system integrations', 'Data migration/import', 'Hospital-specific interface development', 'Vendor-specific customization/development', 'Local infrastructure/components', 'Clinical workflow/process configuration', 'Other'].map((title, index) => [String(index), title]).filter(([value]) => value !== '1'), answer.followups?.['1']) : null;
  const requirementOther = requirements ? correctionText(parent, 'Other implementation requirement', answer.details?.requirements_other) : null;
  return () => {
    const choices = selected(); const otherSelected = choices.some(index => definition.options[Number(index)].startsWith('Other'));
    return {
      selected: choices, text: notes.value.trim(),
      details: { ...Object.fromEntries([...details].filter(([key, input]) => choices.includes(key) && input.value.trim()).map(([key, input]) => [key, input.value.trim()])), ...(requirements && choices.includes('1') ? { requirements_other: requirementOther.value.trim() } : {}) },
      other_items: otherSelected ? correctionStrings(otherItems).slice(0, definition.kind === 'single' ? 1 : 100) : [],
      certification_details: Object.fromEntries([...certificates].filter(([key]) => choices.includes(key)).map(([key, read]) => [key, read()])),
      testing_events: events && choices.includes('0') ? events() : [],
      followups: requirements && choices.includes('1') ? { '1': requirements() } : {},
    };
  };
}
function addAnswerCorrections(preview) {
  const editor = node('details', undefined, 'pdf-corrections'); editor.append(node('summary', 'Add or correct answers from a separate reply'));
  editor.append(node('p', 'Choose a question to add or revise its answer. You can correct several questions before importing. Each correction replaces that question’s answer; the original PDF is retained.', 'muted'));
  const definitions = preview.question_definitions;
  const picker = node('label', 'Question to modify'); const select = node('select');
  const blank = node('option', 'Select a question…'); blank.value = ''; select.append(blank);
  const questions = [...data.questions, ...Object.keys(preview.answers).filter(id => !questionById.has(id)).map(id => ({ id, ...definitions[id] }))];
  for (const question of questions) {
    const option = node('option', `${question.number ? `Q${question.number}` : 'Earlier version'} · ${question.label}${preview.answers[question.id] ? '' : ' (not in PDF)'}`);
    option.value = question.id; select.append(option);
  }
  picker.append(select); editor.append(picker);
  const add = node('button', 'Edit selected question'); add.type = 'button'; editor.append(add);
  const entries = new Map();
  add.addEventListener('click', () => {
    const id = select.value; if (!id) return;
    if (entries.has(id)) { const existing = entries.get(id).card; existing.open = true; existing.scrollIntoView({ block: 'nearest' }); return; }
    const definition = definitions[id]; const answer = preview.answers[id] || {};
    const card = node('details', undefined, 'pdf-correction-question'); card.open = true;
    const title = select.selectedOptions[0].textContent;
    card.append(node('summary', title));
    const original = node('details'); original.append(node('summary', 'Original answer from PDF'));
    for (const line of answer.readable_answer?.length ? answer.readable_answer : ['Not answered']) original.append(node('p', line));
    card.append(original);
    const fields = node('fieldset'); fields.append(node('legend', 'Revised answer'));
    const read = id === 'standards' ? standardsCorrection(fields, answer) : genericCorrection(fields, id, definition, answer, definitions);
    card.append(fields);
    const remove = node('button', 'Keep original answer'); remove.type = 'button';
    remove.addEventListener('click', () => { entries.delete(id); card.remove(); }); card.append(remove);
    entries.set(id, { card, read, initial: JSON.stringify(read()) }); editor.append(card);
  });
  readAnswerOverrides = () => Object.fromEntries([...entries].flatMap(([id, entry]) => {
    const answer = entry.read();
    return JSON.stringify(answer) === entry.initial ? [] : [[id, answer]];
  }));
  pdfPreview.append(editor);
}
function standardsCorrection(fields, answer = {}) {
  const options = questionById.get('standards').options;
  function checkboxes(title, choices, selected = []) {
    const group = node('fieldset', undefined, 'pdf-choice-group'); group.append(node('legend', title));
    const inputs = choices.map(([value, title]) => {
      const label = node('label', undefined, 'pdf-scope'); const input = node('input');
      input.type = 'checkbox'; input.value = value; input.checked = selected.includes(value);
      label.append(input, node('span', title)); group.append(label); return input;
    });
    fields.append(group);
    return () => inputs.filter(input => input.checked).map(input => input.value);
  }
  function textField(title, value = '', multiline = false) {
    const label = node('label', title); const input = node(multiline ? 'textarea' : 'input');
    input.value = value; input.maxLength = 20000;
    if (multiline) input.rows = 3;
    label.append(input); fields.append(label); return input;
  }
  const selected = checkboxes('Supported standards', options.map((title, index) => [String(index), title]), answer.selected);
  const releases = checkboxes('Primary FHIR release used in production (when FHIR is selected)', ['R2', 'R3', 'R4', 'R4B', 'R5', 'Other'].map(value => [value, value]), answer.followups?.['0']);
  const fhirOther = textField('Other FHIR release (optional)', answer.details?.fhir_other);
  const fhirDetail = textField('FHIR use cases / limitations (optional)', answer.details?.['0']);
  const messages = checkboxes('Supported HL7 v2 message types (when HL7 v2 is selected)', ['ADT', 'ORM', 'ORU', 'OML', 'MDM', 'SIU', 'DFT', 'BAR', 'RDE', 'RAS', 'VXU', 'Other', 'Not sure'].map(value => [value, value]), answer.followups?.['1']);
  const v2Other = textField('Other HL7 v2 message types (comma-separated)', answer.details?.hl7v2_other);
  const others = textField('Other supported standards (one per line; select Other above)', (answer.other_items?.length ? answer.other_items : [answer.details?.['5'] || '']).join('\n'), true);
  const notes = textField('Notes / source of the separate reply (optional)', answer.text, true);
  return () => {
    const choices = selected(); const fhir = releases(); const v2 = messages();
    return {
      selected: choices,
      followups: { '0': choices.includes('0') ? fhir : [], '1': choices.includes('1') ? v2 : [] },
      details: {
        ...(choices.includes('0') && fhirDetail.value.trim() ? { '0': fhirDetail.value.trim() } : {}),
        ...(choices.includes('0') && fhir.includes('Other') ? { fhir_other: fhirOther.value.trim() } : {}),
        ...(choices.includes('1') && v2.includes('Other') ? { hl7v2_other: v2Other.value.trim() } : {}),
      },
      other_items: choices.includes('5') ? others.value.split('\n').map(value => value.trim()).filter(Boolean) : [],
      text: notes.value.trim(),
    };
  };
}
pdfForm.addEventListener('submit', async event => {
  event.preventDefault(); pdfPreviewButton.disabled = true; pdfStatus.textContent = 'Reading PDF…';
  readAnswerOverrides = null; pdfPreview.hidden = true; pdfPreview.replaceChildren();
  try {
    const { preview } = await sendPdf('preview');
    pdfStatus.textContent = 'Review the recovered details and answers, then import the response.';
    for (const message of preview.warnings) pdfPreview.append(node('p', message, 'pdf-warning'));
    const fields = node('div', undefined, 'pdf-identity');
    for (const [key, title] of Object.entries({ providerName: 'Company / provider', solutionName: 'Solution / product', respondentName: 'Respondent (optional)', respondentEmail: 'Respondent email' })) {
      const label = node('label', title); const input = node('input'); input.name = key;
      input.value = preview.respondent[key] || ''; input.type = key === 'respondentEmail' ? 'email' : 'text';
      input.maxLength = key === 'respondentEmail' ? 254 : 200; input.required = key !== 'respondentName';
      label.append(input); fields.append(label);
    }
    pdfPreview.append(fields, node('p', `Questionnaire version ${preview.version} · ${Object.keys(preview.answers).length} questions recovered`));
    const scopes = node('fieldset'); scopes.append(node('legend', 'Solution scope'));
    for (const [code, title] of Object.entries(data.scopes).filter(([code]) => ['A', 'B', 'C', 'D'].includes(code))) {
      const label = node('label', undefined, 'pdf-scope'); const input = node('input');
      input.type = 'checkbox'; input.name = 'scopes'; input.value = code; input.checked = preview.scopes.includes(code);
      label.append(input, node('span', `${code}. ${title}`)); scopes.append(label);
    }
    pdfPreview.append(scopes);
    const answers = node('details'); answers.append(node('summary', 'Review recovered answers'));
    for (const [id, answer] of Object.entries(preview.answers)) {
      answers.append(node('h3', answer.question || questionById.get(id)?.label || id));
      const lines = answer.readable_answer || [];
      for (const line of lines.length ? lines : ['Not answered']) answers.append(node('p', line));
    }
    pdfPreview.append(answers);
    addAnswerCorrections(preview);
    const save = node('button', 'Import response'); save.type = 'button';
    save.addEventListener('click', async () => {
      if (!pdfForm.reportValidity()) return;
      if (!pdfForm.querySelector('input[name=scopes]:checked')) { pdfStatus.textContent = 'Select at least one solution scope.'; return; }
      save.disabled = true; pdfPreviewButton.disabled = true;
      pdfStatus.textContent = 'Saving response…';
      try {
        const result = await sendPdf('import');
        pdfStatus.textContent = `Imported response #${result.id}. Refreshing analysis…`;
        window.location.reload();
      } catch (failure) {
        pdfStatus.textContent = failure.message; save.disabled = false; pdfPreviewButton.disabled = false;
      }
    });
    pdfPreview.append(save); pdfPreview.hidden = false;
  } catch (failure) { pdfStatus.textContent = failure.message; }
  finally { pdfPreviewButton.disabled = false; }
});
for (const name of [...new Set(data.responses.map(r => r.provider))].sort()) {
  const option = node('option', name); option.value = name; provider.append(option);
}
for (const [key, label] of Object.entries(data.scopes)) {
  const option = node('option', label); option.value = key; scope.append(option);
}
function addChart(parent, groups, denominator) {
  for (const [label, voters] of groups) {
    const row = node('div', undefined, 'bar-row');
    const button = node('button', undefined, 'bar');
    const fill = node('span', undefined, 'bar-fill');
    fill.style.width = `${denominator ? voters.length / denominator * 100 : 0}%`;
    const count = node('span', `${voters.length} of ${denominator}`, 'bar-count');
    const names = voters.map(r => `${r.provider}${r.solution ? ' / ' + r.solution : ''} (response #${r.id})`).join('\n');
    const heading = node('span', undefined, 'bar-heading');
    heading.append(node('span', label, 'bar-label'), count);
    const track = node('span', undefined, 'bar-track');
    track.append(fill);
    button.append(heading, track);
    button.setAttribute('aria-label', `${label}: ${voters.length} responses. ${names || 'No respondents'}`);
    button.addEventListener('click', () => row.classList.toggle('open'));
    row.append(button, node('div', names || 'No respondents', 'voters'));
    parent.append(row);
  }
}
function addPie(parent, groups, palette) {
  const total = [...groups.values()].reduce((sum, voters) => sum + voters.length, 0);
  if (!total) { parent.append(node('p', 'No answers yet.', 'empty')); return; }
  const colors = palette || ['#007d76', '#dc8b28', '#526ac7', '#b05280', '#72943b', '#9263b3', '#387d9d', '#a75a3b'];
  const layout = node('div', undefined, 'pie-layout');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 240 240');
  svg.setAttribute('class', 'pie');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', 'Single-choice answer distribution');
  const legend = node('div', undefined, 'pie-legend');
  const tooltip = node('div', 'Hover, focus or tap a slice to see providers.', 'pie-tooltip');
  tooltip.setAttribute('aria-live', 'polite');
  let angle = -Math.PI / 2;
  let index = 0;
  for (const [label, voters] of groups) {
    const color = colors[index++ % colors.length];
    const percent = voters.length / total * 100;
    const caption = `${label}: ${voters.length} of ${total}`;
    const names = voters.map(r => `${r.provider}${r.solution ? ' / ' + r.solution : ''} (response #${r.id})`).join('\n');
    const show = () => { tooltip.textContent = `${caption}\n${names || 'No respondents'}`; };
    const button = node('button', undefined, 'pie-key');
    const swatch = node('span', undefined, 'pie-swatch'); swatch.style.backgroundColor = color;
    button.append(swatch, node('span', caption));
    for (const event of ['mouseenter', 'focus', 'click']) button.addEventListener(event, show);
    legend.append(button);
    if (!voters.length) continue;
    const end = angle + voters.length / total * Math.PI * 2;
    const shape = document.createElementNS('http://www.w3.org/2000/svg', voters.length === total ? 'circle' : 'path');
    if (voters.length === total) {
      shape.setAttribute('cx', '120'); shape.setAttribute('cy', '120'); shape.setAttribute('r', '110');
    } else {
      shape.setAttribute('d', `M120 120 L${120 + 110 * Math.cos(angle)} ${120 + 110 * Math.sin(angle)} A110 110 0 ${end - angle > Math.PI ? 1 : 0} 1 ${120 + 110 * Math.cos(end)} ${120 + 110 * Math.sin(end)} Z`);
    }
    shape.setAttribute('fill', color); shape.setAttribute('stroke', 'white'); shape.setAttribute('stroke-width', '2');
    shape.setAttribute('tabindex', '0'); shape.setAttribute('role', 'button'); shape.setAttribute('aria-label', caption);
    for (const event of ['mouseenter', 'focus', 'click']) shape.addEventListener(event, show);
    shape.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); show(); } });
    svg.append(shape); angle = end;
  }
  layout.append(svg, legend); parent.append(layout, tooltip);
  parent.append(node('p', 'Counts are among answered submissions; unanswered and not-asked responses are excluded.', 'muted'));
}
function addGroup(groups, label, response) {
  if (!groups.has(label)) groups.set(label, []);
  if (!groups.get(label).some(r => r.id === response.id)) groups.get(label).push(response);
}
const normalizeOther = value => value.trim().replace(/\s+/g, ' ').toLowerCase();
const otherOption = q => q.id === 'certifications' ? undefined : (q.options || []).find(label => /^Other(?:\b|\s*\()/i.test(label));
const groupingMap = id => new Map(data.other_groupings.filter(item => item.question_id === id).map(item => [item.answer, item.group]));
// An Other answer moved to notes is only a specification: shown with the question, never counted.
const NOTE_GROUP = '__note__';
// Other answers that were manually counted as one of the question's standard options.
function manualCounts(q, response) {
  const grouped = groupingMap(q.id);
  const standard = (q.options || []).filter(option => option !== otherOption(q));
  return otherItems(q, response)
    .map(item => ({ item, group: grouped.get(normalizeOther(item)) }))
    .filter(entry => entry.group && standard.includes(entry.group));
}
function noteLines(q, rows) {
  const grouped = groupingMap(q.id);
  return sortedVendors(rows).flatMap(response => otherItems(q, response)
    .filter(item => grouped.get(normalizeOther(item)) === NOTE_GROUP)
    .map(item => `${productLabel(response)}: “${item}”`));
}
function manualCountLines(q, rows) {
  return sortedVendors(rows).flatMap(response => manualCounts(q, response)
    .map(entry => `${productLabel(response)}: Other “${entry.item}” → ${entry.group}`));
}
// Shown with the question: the original wording of Other answers counted as a standard answer.
function groupedOtherNote(q, rows) {
  const notes = noteLines(q, rows);
  const grouped = manualCountLines(q, rows);
  if (!notes.length && !grouped.length) return null;
  const box = node('div', undefined, 'question-note');
  box.append(node('strong', 'Notes'));
  const list = node('ul', undefined, 'manual-counts');
  for (const line of [...notes, ...grouped]) list.append(node('li', line));
  box.append(list);
  return box;
}
const hasWorkflow = workflow => Boolean(workflow && ((workflow.reused_data || []).length || workflow.write_back || workflow.separate_app || workflow.patient_context || workflow.manual_steps));
function otherItems(q, response) {
  const structured = response.answer_data?.[q.id];
  if (structured && Array.isArray(structured.other_items)) {
    const items = structured.other_items.map(item => String(item).trim()).filter(Boolean);
    if (items.length) return items;
  }
  const label = otherOption(q);
  if (!label) return [];
  return (response.answers[q.id] || '').split('\n').flatMap(line => {
    if (line.startsWith(label + ': ')) {
      const value = line.slice(label.length + 2).replace(/^Yes; Description: /, '').trim();
      return value && value !== 'Not answered' ? [value] : [];
    }
    // New specialty answers use a shorter Other prefix in the readable column.
    if (q.kind === 'capabilities' && line.startsWith('Other: ')) return [line.slice(7).trim()];
    return [];
  }).filter(Boolean);
}
// One row control for an Other answer: place it into a category, create a new one, or move it to notes.
function groupingControl(q, answer, current, categories, { allowNew = true, allowNote = true, placeholder = 'Place into category…' } = {}) {
  const isNote = current === NOTE_GROUP;
  const known = [...new Set([...categories, ...(current && !isNote ? [current] : [])])];
  const box = node('div', undefined, 'grouping-choice');
  const select = node('select');
  for (const [value, caption] of [['', placeholder], ...known.map(label => [label, label]), ...(allowNew ? [['__new__', 'New category…']] : [])]) {
    const option = node('option', caption); option.value = value; select.append(option);
  }
  select.value = isNote ? '' : current || '';
  select.disabled = isNote;
  select.setAttribute('aria-label', `Category for ${answer}`);
  const input = node('input'); input.type = 'text'; input.maxLength = 200; input.placeholder = 'New category name'; input.hidden = true;
  input.setAttribute('aria-label', `New category for ${answer}`);
  select.addEventListener('change', () => { input.hidden = select.value !== '__new__'; if (!input.hidden) input.focus(); });
  box.append(select, input);
  const status = node('span', '', 'muted'); status.setAttribute('role', 'status');
  const save = node('button', 'Save'); save.type = 'button'; save.disabled = isNote;
  save.addEventListener('click', () => saveGrouping(q, answer, { value: select.value === '__new__' ? input.value : select.value }, status));
  const parts = [box, save];
  if (allowNote) {
    const noteButton = node('button', isNote ? 'Remove from notes' : 'Move to notes'); noteButton.type = 'button';
    noteButton.addEventListener('click', () => saveGrouping(q, answer, { value: isNote ? '' : NOTE_GROUP }, status));
    parts.push(noteButton);
  }
  parts.push(status);
  return parts;
}
async function saveGrouping(q, answer, input, status) {
  const group = input.value.trim();
  status.textContent = 'Saving…';
  try {
    const response = await fetch(groupingUrl, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
      body: JSON.stringify({ question_id: q.id, answer, group }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const saved = await response.json();
    data.other_groupings = data.other_groupings.filter(item => !(item.question_id === q.id && item.answer === saved.answer));
    if (saved.group) data.other_groupings.push(saved);
    render();
  } catch {
    status.textContent = 'Could not save the grouping. Please try again.';
  }
}
function addOtherAnswers(card, q, rows, denominator) {
  if (!otherOption(q)) return;
  const variants = new Map();
  const mappings = new Map(data.other_groupings.filter(item => item.question_id === q.id).map(item => [item.answer, item.group]));
  for (const response of rows) for (const item of otherItems(q, response)) {
    const key = normalizeOther(item);
    if (!variants.has(key)) variants.set(key, { label: item, voters: [] });
    variants.get(key).voters.push(response);
  }
  if (!variants.size && q.kind === 'single') return;
  card.append(node('hr', undefined, 'other-divider'), node('h3', q.kind === 'single' ? 'Group Other answers' : 'Additional answers (Other)'));
  if (!variants.size) { card.append(node('p', 'No additional answers yet.', 'muted')); return; }
  const groups = new Map();
  for (const [key, variant] of variants) {
    if (mappings.get(key) === NOTE_GROUP) continue;
    const label = mappings.get(key) || variant.label;
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(...variant.voters);
  }
  if (q.kind !== 'single' && groups.size) addChart(card, groups, [...variants.entries()].filter(([key]) => mappings.get(key) !== NOTE_GROUP).reduce((total, [, variant]) => total + variant.voters.length, 0));
  card.append(node('h4', 'Original answers and grouping'));
  const standardOptions = (q.options || []).filter(option => option !== otherOption(q));
  const customGroups = [...mappings.values()].filter(value => value !== NOTE_GROUP && !standardOptions.includes(value)).sort();
  for (const [key, variant] of variants) {
    const row = node('div', undefined, 'grouping-row');
    const current = mappings.get(key) || '';
    const label = node('span', `${variant.label} · ${variant.voters.length} ${variant.voters.length === 1 ? 'answer' : 'answers'}${current === NOTE_GROUP ? ' · in notes' : ''}`);
    const options = q.id === 'apiAccess'
      ? { allowNew: false, placeholder: 'Place on scale…' }
      : {};
    row.append(label, ...groupingControl(q, variant.label, current, q.id === 'apiAccess' ? standardOptions : [...standardOptions, ...customGroups], options));
    card.append(row);
  }
}
function clinicalRecords(rows) {
  const records = [];
  const functional = data.questions.find(q => q.id === 'clinicalCapabilities')?.options || [];
  const specialties = data.questions.find(q => q.id === 'specialties')?.options || [];
  const functionGroups = groupingMap('clinicalFunction');
  const specialtyGroups = groupingMap('clinicalSpecialty');
  for (const response of rows) {
    const answer = response.answer_data?.clinicalCapabilities || {};
    if (Array.isArray(answer.offerings)) {
      for (const entry of answer.offerings) {
        if (!entry || !String(entry.name || '').trim()) continue;
        records.push({
          response, name: String(entry.name).trim(),
          developer: entry.source === 'partner' ? String(entry.developer || 'Developer not specified').trim() : response.provider,
          source: entry.source, kind: entry.kind,
          description: String(entry.description || '').trim(),
          purposes: (entry.purposes || []).map(value => value === 'Other' ? `Other: ${entry.purpose_other || 'not specified'}` : value),
          cisRelationship: String(entry.cis_relationship || ''),
          cisRelationshipOther: String(entry.cis_relationship_other || ''),
          cisIntegration: String(entry.cis_integration || ''),
          categoryB: entry.category_b === true,
          workflow: entry.kind === 'core' || (entry.kind === 'function' && entry.category_b && (entry.cis_relationship === 'none' || entry.cis_integration === 'no')) || (entry.kind === 'integration' && response.version < 7 && !hasWorkflow(entry.workflow)) ? null : entry.workflow || null,
          functions: [...new Set([...(entry.functions || []), ...(entry.other_functions || []).map(value => functionGroups.get(normalizeOther(value)) || value)].filter(value => value && value !== NOTE_GROUP))],
          specialties: [...new Set([...(entry.specialties || []), ...(entry.other_specialties || []).map(value => specialtyGroups.get(normalizeOther(value)) || value), ...(entry.all_specialties ? ['Across specialties'] : [])].filter(value => value && value !== NOTE_GROUP))],
          otherFunctions: (entry.other_functions || []).filter(Boolean),
          otherSpecialties: (entry.other_specialties || []).filter(Boolean),
        });
      }
      continue;
    }
    // Earlier questionnaires stored a product separately under each functional area and specialty.
    const legacy = new Map();
    for (const [questionId, labels, tag] of [['clinicalCapabilities', functional, 'functions'], ['specialties', specialties, 'specialties']]) {
      const old = response.answer_data?.[questionId];
      if (!old?.rows) continue;
      for (const [index, label] of labels.entries()) {
        if (old.rows[index]?.provided !== 'yes') continue;
        const row = old.rows[index];
        const products = old.products?.[index] || (row.name ? [row] : []);
        for (const product of products) {
          if (!String(product.name || '').trim()) continue;
          const source = product.source === '1' ? 'partner' : 'native';
          const key = `${source}:${normalizeOther(product.name)}`;
          if (!legacy.has(key)) legacy.set(key, { response, name: product.name, developer: source === 'native' ? response.provider : 'Developer not specified', source, kind: source === 'partner' ? 'integration' : 'function', description: product.description || '', functions: [], specialties: [], otherFunctions: [], otherSpecialties: [], workflow: null });
          const record = legacy.get(key);
          if (!record[tag].includes(label)) record[tag].push(label);
        }
      }
    }
    records.push(...legacy.values());
  }
  return records;
}
function addClinicalCatalog(card, rows) {
  const records = clinicalRecords(rows);
  if (!records.length) { card.append(node('p', 'No products or modules reported yet.', 'empty')); return; }
  const mappings = new Map(data.other_groupings.filter(item => item.question_id === 'clinicalProduct').map(item => [item.answer, item.group]));
  const groups = new Map();
  const variants = new Map();
  for (const record of records) {
    const raw = `${record.developer} — ${record.name}`;
    const key = normalizeOther(raw);
    if (!variants.has(key)) variants.set(key, raw);
    const label = mappings.get(key) || raw;
    if (!groups.has(label)) groups.set(label, { label, descriptions: new Set(), functions: new Set(), specialties: new Set(), purposes: new Set(), relationships: new Set(), integrationStatuses: new Set(), integrators: new Set(), offeredBy: new Set(), suppliedBy: new Set(), coreBy: new Set(), workflowReports: [] });
    const group = groups.get(label);
    if (record.description) group.descriptions.add(record.description);
    record.functions.forEach(value => group.functions.add(value));
    record.specialties.forEach(value => group.specialties.add(value));
    (record.purposes || []).forEach(value => group.purposes.add(value));
    if (record.categoryB) {
      group.relationships.add(record.cisRelationship === 'other' ? `Other: ${record.cisRelationshipOther || 'not specified'}` : cisRelationshipLabels[record.cisRelationship] || 'Not answered');
      group.integrationStatuses.add(cisIntegrationLabels[record.cisIntegration] || 'Not answered');
    }
    if (record.workflow) group.workflowReports.push({ response: record.response, workflow: record.workflow });
    if (record.kind === 'core') group.coreBy.add(record.response.provider);
    if (record.source === 'partner') {
      if (record.response.scopes.includes('A')) group.integrators.add(record.response.provider);
      else group.suppliedBy.add(record.response.provider);
    } else group.offeredBy.add(record.response.provider);
  }
  const detailsFor = group => {
    const entry = node('div', undefined, 'catalog-product');
    entry.append(node('h4', group.label));
    for (const description of group.descriptions) entry.append(node('p', description, 'catalog-description'));
    if (group.coreBy.size) entry.append(node('p', `Core CIS coverage: ${[...group.coreBy].sort().join(', ')}`, 'muted'));
    if (group.offeredBy.size) entry.append(node('p', `Developed / offered by: ${[...group.offeredBy].sort().join(', ')}`, 'muted'));
    if (group.integrators.size) entry.append(node('p', `Integrated by CIS providers: ${[...group.integrators].sort().join(', ')}`, 'muted'));
    if (group.suppliedBy.size) entry.append(node('p', `Supplied by: ${[...group.suppliedBy].sort().join(', ')}`, 'muted'));
    if (group.purposes.size) entry.append(node('p', `Integration type / purpose: ${[...group.purposes].sort().join(', ')}`, 'muted'));
    if (group.relationships.size) entry.append(node('p', `CIS relationship: ${[...group.relationships].sort().join(', ')}`, 'muted'));
    if (group.integrationStatuses.size) entry.append(node('p', `Typically integrated with CIS: ${[...group.integrationStatuses].sort().join(', ')}`, 'muted'));
    if (group.workflowReports.length) {
      const report = node('details', undefined, 'catalog-workflow');
      report.append(node('summary', `Connected CIS workflow integration · ${group.workflowReports.length} ${group.workflowReports.length === 1 ? 'report' : 'reports'}`));
      const labels = {
        reused_data: { patient: 'Patient details', medication: 'Medication data', lab: 'Laboratory results', none: 'None of these', unknown: 'Not sure' },
        write_back: { automatic: 'Automatically', user_action: 'After user action', manual: 'Manual transfer', none: 'No write-back', unknown: 'Not sure / not applicable' },
        separate_app: { embedded: 'Embedded in CIS', sso: 'Separate app with single sign-on', separate_login: 'Separate sign-in', unknown: 'Not sure' },
        patient_context: { automatic: 'Automatically transferred', manual: 'Patient selected again', none: 'No transfer', unknown: 'Not sure / not applicable' },
      };
      for (const item of group.workflowReports) {
        report.append(node('h5', `${item.response.provider} · response #${item.response.id}`));
        const list = node('dl');
        for (const [key, title] of [['reused_data', 'Connected CIS data reused'], ['write_back', 'Write-back'], ['separate_app', 'Separate application'], ['patient_context', 'Patient context'], ['manual_steps', 'Manual steps']]) {
          const value = item.workflow[key];
          const readable = key === 'manual_steps' ? value : key === 'reused_data' ? (value || []).map(code => code === 'other' ? `Other: ${item.workflow.other_reused_data || 'not specified'}` : labels.reused_data[code] || code).join(', ') : labels[key][value];
          list.append(node('dt', title), node('dd', readable || 'Not answered'));
        }
        report.append(list);
      }
      entry.append(report);
    }
    return entry;
  };
  for (const [heading, field] of [['By specialty', 'specialties'], ['By functional area', 'functions']]) {
    card.append(node('h3', heading));
    const categories = new Map();
    for (const group of groups.values()) for (const tag of group[field]) {
      if (!categories.has(tag)) categories.set(tag, []);
      categories.get(tag).push(group);
    }
    if (!categories.size) card.append(node('p', 'No categories reported yet.', 'muted'));
    for (const [tag, products] of [...categories].sort((a, b) => a[0].localeCompare(b[0]))) {
      const section = node('section', undefined, 'catalog-category');
      section.append(node('h4', tag));
      for (const product of products.sort((a, b) => a.label.localeCompare(b.label))) section.append(detailsFor(product));
      card.append(section);
    }
  }
  const untagged = [...groups.values()].filter(group => !group.functions.size && !group.specialties.size);
  if (untagged.length) {
    card.append(node('h3', 'Products without a category'));
    untagged.forEach(group => card.append(detailsFor(group)));
  }
  const editor = node('details', undefined, 'catalog-editor');
  editor.append(node('summary', 'Merge names for the same product'));
  editor.append(node('p', 'Enter the same “Developer — Product” group name for entries that refer to the same product. The original answers remain unchanged.', 'muted'));
  const suggestions = node('datalist'); suggestions.id = 'clinical-product-groups';
  for (const label of [...groups.keys()].sort()) { const option = node('option'); option.value = label; suggestions.append(option); }
  editor.append(suggestions);
  for (const [key, label] of [...variants].sort((a, b) => a[1].localeCompare(b[1]))) {
    const row = node('div', undefined, 'grouping-row');
    const input = node('input'); input.type = 'text'; input.maxLength = 200; input.value = mappings.get(key) || '';
    input.placeholder = 'Developer — Product'; input.setAttribute('list', suggestions.id);
    input.setAttribute('aria-label', `Product group for ${label}`);
    const button = node('button', 'Save grouping'); button.type = 'button';
    const status = node('span', '', 'muted'); status.setAttribute('role', 'status');
    button.addEventListener('click', () => saveGrouping({ id: 'clinicalProduct' }, label, input, status));
    row.append(node('span', label), input, button, status); editor.append(row);
  }
  card.append(editor);
}
const workflowLabels = {
  reused_data: { patient: 'Patient details', medication: 'Medication data', lab: 'Laboratory results', none: 'None', unknown: 'Not sure' },
  write_back: { automatic: 'Automatic', user_action: 'After user action', manual: 'Manual transfer', none: 'None', unknown: 'Not sure' },
  separate_app: { embedded: 'Embedded in CIS', sso: 'Separate app with SSO', separate_login: 'Separate sign-in', unknown: 'Not sure' },
  patient_context: { automatic: 'Automatic', manual: 'Patient selected again', none: 'None', unknown: 'Not sure' },
};
const cisRelationshipLabels = {
  integration: 'Requires integration with a hospital-wide CIS, but is not tied to a specific CIS vendor',
  specific: 'Requires integration with a specific CIS/platform',
  either: 'Can operate independently or be integrated with a hospital-wide CIS',
  none: 'Does not integrate with a hospital-wide CIS',
};
const previousCisRelationshipLabels = {
  independent: 'Can operate independently of a specific hospital-wide CIS',
  integration: 'Requires integration with a hospital-wide CIS but is not tied to a specific CIS vendor',
  specific: 'Requires a specific CIS/platform',
  either: 'Can be used either independently or integrated with a hospital-wide CIS',
};
const cisIntegrationLabels = { yes: 'Yes', optional: 'Optional / depends on implementation', no: 'No' };
function workflowCell(record, field) {
  if (record.kind === 'core') return '—';
  if (record.kind === 'function' && record.categoryB && (record.cisRelationship === 'none' || record.cisIntegration === 'no')) return 'Not applicable';
  if (!record.workflow) return record.kind === 'integration' && record.response.version < 7 ? 'Not collected in this form version' : 'Not reported';
  const value = record.workflow[field];
  if (field === 'manual_steps') return String(value || '').trim() || 'Not answered';
  if (field === 'reused_data') return (value || []).map(code => code === 'other' ? `Other: ${record.workflow.other_reused_data || 'not specified'}` : workflowLabels.reused_data[code] || code).join(', ') || 'Not answered';
  return workflowLabels[field][value] || 'Not answered';
}
function addCanonicalEditor(parent, id, title, variants, suggestions, { allowNote = true } = {}) {
  if (!variants.size) return;
  const editor = node('details', undefined, 'catalog-editor');
  if (id === 'clinicalProduct') editor.id = 'product-match-editor';
  editor.open = openEditors.has(id);
  editor.addEventListener('toggle', () => editor.open ? openEditors.add(id) : openEditors.delete(id));
  editor.append(node('summary', title));
  const mappings = groupingMap(id);
  const categories = [...new Set([...suggestions, ...[...mappings.values()].filter(value => value !== NOTE_GROUP)])].sort();
  for (const [key, variant] of [...variants].sort((a, b) => a[1].label.localeCompare(b[1].label))) {
    const row = node('div', undefined, 'grouping-row');
    row.dataset.variant = key;
    const current = mappings.get(key) || '';
    row.append(node('span', `${variant.label} · ${variant.count} ${variant.count === 1 ? 'entry' : 'entries'}${current === NOTE_GROUP ? ' · in notes' : ''}`),
      ...groupingControl({ id }, variant.label, current, categories, { allowNote, placeholder: allowNote ? 'Place into category…' : 'Merge with…' }));
    row.querySelectorAll('button').forEach(button => button.addEventListener('click', () => openEditors.add(id)));
    editor.append(row);
  }
  parent.append(editor);
}
function productNotes(records, productName) {
  const lines = [];
  for (const [id, field, kind] of [['clinicalFunction', 'otherFunctions', 'functional area'], ['clinicalSpecialty', 'otherSpecialties', 'specialty']]) {
    const mappings = groupingMap(id);
    for (const record of records) for (const value of record[field]) {
      if (mappings.get(normalizeOther(value)) === NOTE_GROUP) lines.push(`${productName(record)} (${kind}): “${value}”`);
    }
  }
  if (!lines.length) return null;
  const box = node('div', undefined, 'question-note');
  box.append(node('strong', 'Notes'));
  const list = node('ul', undefined, 'manual-counts');
  for (const line of [...new Set(lines)].sort()) list.append(node('li', line));
  box.append(list);
  return box;
}
function variantsFor(records, field) {
  const variants = new Map();
  for (const record of records) for (const value of record[field]) {
    const key = normalizeOther(value);
    if (!variants.has(key)) variants.set(key, { label: value, count: 0 });
    variants.get(key).count += 1;
  }
  return variants;
}
function renderProductComparison(rows) {
  products.replaceChildren();
  const records = clinicalRecords(rows);
  if (!records.length) {
    products.append(node('p', 'No products or modules reported yet.', 'empty'));
    return;
  }
  const productGroups = groupingMap('clinicalProduct');
  const productName = record => {
    const raw = `${record.developer} — ${record.name}`;
    return productGroups.get(normalizeOther(raw)) || raw;
  };
  // Name clean-up stays available: groupings feed the module chips and the grid.
  const card = node('details', undefined, 'card catalog-editor-card');
  card.append(node('summary', 'Clean up module and product names'));
  const functionOptions = data.questions.find(q => q.id === 'clinicalCapabilities')?.options || [];
  const specialtyOptions = data.clinical_specialties || [];
  addCanonicalEditor(card, 'clinicalFunction', 'Group additional functional areas', variantsFor(records, 'otherFunctions'), functionOptions);
  addCanonicalEditor(card, 'clinicalSpecialty', 'Group additional specialties', variantsFor(records, 'otherSpecialties'), specialtyOptions.filter(value => !value.startsWith('Other')));
  addCanonicalEditor(card, 'clinicalProduct', 'Merge names for the same product', variantsFor(records.map(record => ({ raw: [`${record.developer} — ${record.name}`] })), 'raw'), [], { allowNote: false });
  const notes = productNotes(records, productName);
  if (notes) card.insertBefore(notes, card.children[1] || null);
  products.append(renderModuleFinder(records, productName), card);
}
const scopedQuestions = {
  thirdPartyIntegration: ['A'], developerIndependence: ['A'], developerResources: ['A'], thirdPartyApproval: ['A'],
  appIntegrationStandards: ['A', 'B', 'C', 'D'], structuredTypes: ['A', 'B', 'C', 'D'],
  terminologies: ['A', 'B', 'C', 'D'], clinicalModels: ['A', 'B', 'C', 'D'],
  clinicalCapabilities: ['A', 'B'], documentationMethods: ['A', 'B'],
  dataCapabilities: ['C'], dataExchangeHandling: ['C'], dataIndependent: ['C'],
  patientFunctions: ['D'], languages: ['D'], aggregationMethods: ['D'], writeBack: ['D'], patientIndependent: ['D'], patientExchange: ['D'],
  rollout: ['A'], migration: ['A'], goLive: ['A'], requirements: ['B', 'C', 'D'],
};
const cisIntegrationOptions = ['0', '1', '2', '3', '4', '5', '6', '7', '8'];
function answerSelection(response, id) { return response.answer_data?.[id]?.selected || []; }
function screeningStatus(response, id, allowed, introduced = 6) {
  if (response.version < introduced) return 'earlierRouting';
  const selected = answerSelection(response, id);
  if (!selected.length) return 'screenUnanswered';
  return selected.some(value => allowed.includes(value)) ? 'eligible' : 'notApplicable';
}
const missingAfterScreen = status => status === 'eligible' ? 'notRecorded' : status;
function answerStatus(q, response) {
  const text = response.answers[q.id];
  if (text !== null) return text?.trim() ? 'answered' : 'unanswered';
  if (response.version < q.introduced) return 'earlierForm';
  if (q.legacy) return response.version >= 5 ? 'retiredForm' : 'notRecorded';
  const scopes = scopedQuestions[q.id];
  if (scopes && !scopes.some(value => response.scopes.includes(value))) return 'notApplicable';
  if (['developerIndependence', 'developerResources', 'thirdPartyApproval'].includes(q.id))
    return missingAfterScreen(screeningStatus(response, 'thirdPartyIntegration', cisIntegrationOptions, 5));
  if (['structuredTypes', 'clinicalModels', 'reportingMethods', 'research', 'secondary', 'switzerland', 'archive'].includes(q.id))
    return missingAfterScreen(screeningStatus(response, 'dataRetention', ['0', '1'], 13));
  if (q.id === 'export')
    return missingAfterScreen(screeningStatus(response, 'dataRetention', ['0'], 13));
  if (q.id === 'exportDetails') {
    const status = answerStatus(questionById.get('export'), response);
    if (status !== 'answered' && status !== 'unanswered' && status !== 'notRecorded') return status;
    return missingAfterScreen(screeningStatus(response, 'export', ['2', '3', '4'], 1));
  }
  if (q.id === 'documentationMethods') {
    const offerings = response.answer_data?.clinicalCapabilities?.offerings;
    if (!Array.isArray(offerings)) return response.version < 5 ? 'earlierForm' : 'screenUnanswered';
    return offerings.some(offering => ['core', 'function'].includes(offering.kind) && [...(offering.functions || []), ...(offering.other_functions || [])].some(value => String(value).trim().toLowerCase() === 'clinical documentation')) ? 'notRecorded' : 'notApplicable';
  }
  return 'notRecorded';
}
function coverageFor(q, rows) {
  const groups = { answered: [], unanswered: [], notApplicable: [], screenUnanswered: [], earlierForm: [], earlierRouting: [], retiredForm: [], notRecorded: [] };
  for (const response of rows) groups[answerStatus(q, response)].push(response);
  return groups;
}
const scopeOrder = Object.keys(data.scopes);
function sortedVendors(rows) {
  const primaryScope = response => Math.min(...response.scopes.map(code => scopeOrder.indexOf(code)).filter(index => index >= 0), scopeOrder.length);
  return [...rows].sort((a, b) => primaryScope(a) - primaryScope(b) || a.provider.localeCompare(b.provider) || a.id - b.id);
}
function vendorTable(card, columns, rows, cellFor, { totals = false, additionalStart = -1, statusFor = null } = {}) {
  const scroll = node('div', undefined, 'matrix-scroll');
  const table = node('table', undefined, 'answer-matrix');
  const head = node('thead');
  const headings = node('tr');
  headings.append(node('th', 'Product / submission'));
  if (statusFor) headings.append(node('th', 'Response'));
  columns.forEach((label, index) => {
    const heading = node('th', label);
    if (index === additionalStart) heading.classList.add('additional-column');
    headings.append(heading);
  });
  head.append(headings); table.append(head);
  const body = node('tbody');
  let previousScope = null;
  for (const response of sortedVendors(rows)) {
    const first = scopeOrder.find(code => response.scopes.includes(code)) || 'Other';
    if (first !== previousScope) {
      const group = node('tr', undefined, 'vendor-group');
      const label = node('th', first === 'Other' ? 'Scope not specified' : `${first} · ${data.scopes[first]}`);
      label.colSpan = columns.length + 1 + (statusFor ? 1 : 0); group.append(label); body.append(group);
      previousScope = first;
    }
    const row = node('tr');
    const vendor = node('th', undefined, 'vendor-name');
    vendor.scope = 'row';
    vendor.append(node('strong', response.solution || 'Unnamed product'));
    vendor.append(node('small', `${response.provider || 'Unnamed provider'} · #${response.id} · ${response.scopes.join(', ') || 'No scope'}`));
    row.append(vendor);
    if (statusFor) row.append(node('td', statusFor(response) === 'answered' ? 'Answered' : 'Unanswered', 'answer-status'));
    columns.forEach((label, index) => {
      const value = cellFor(response, label);
      const cell = node('td', value === 1 ? '✓' : value || '—', value ? 'matrix-yes' : 'matrix-no');
      if (index === additionalStart) cell.classList.add('additional-column');
      cell.setAttribute('aria-label', `${response.solution || 'Unnamed product'} — ${response.provider}: ${label}: ${value === 1 ? 'Yes' : value || 'No'}`);
      row.append(cell);
    });
    body.append(row);
  }
  table.append(body);
  if (totals) {
    const foot = node('tfoot'); const row = node('tr'); row.append(node('th', 'Answer count'));
    if (statusFor) row.append(node('td', ''));
    columns.forEach((label, index) => {
      const total = rows.reduce((sum, response) => sum + (cellFor(response, label) || 0), 0);
      const cell = node('td', String(total));
      if (index === additionalStart) cell.classList.add('additional-column');
      row.append(cell);
    });
    foot.append(row); table.append(foot);
  }
  scroll.append(table); card.append(scroll);
}
function addMultiMatrix(card, q, eligible) {
  const predefined = (q.options || []).filter(label => label !== otherOption(q));
  const grouped = groupingMap(q.id);
  const perResponse = new Map();
  const additions = new Set();
  let hasUngrouped = false;
  for (const response of eligible) {
    const values = new Map();
    const increment = label => values.set(label, (values.get(label) || 0) + 1);
    const selected = answerSelection(response, q.id);
    if (selected.length) {
      for (const index of selected) {
        const label = q.options?.[Number(index)];
        if (label && label !== otherOption(q)) increment(label);
      }
    } else {
      const lines = (response.answers[q.id] || '').split('\n');
      for (const label of predefined) if (lines.some(line => line === label || line.startsWith(label + ': '))) increment(label);
    }
    for (const item of otherItems(q, response)) {
      const group = grouped.get(normalizeOther(item));
      if (group === NOTE_GROUP) continue;
      if (group) {
        increment(group);
        if (!predefined.includes(group)) additions.add(group);
      } else { increment('Other (ungrouped)'); hasUngrouped = true; }
    }
    perResponse.set(response.id, values);
  }
  const columns = [...predefined, ...[...additions].sort(), ...(otherOption(q) || hasUngrouped ? ['Other (ungrouped)'] : [])];
  card.append(node('p', 'A tick means the provider selected the feature. A number means several additional answers were grouped into the same feature. The last row counts answers.', 'muted'));
  vendorTable(card, columns, eligible, (response, label) => perResponse.get(response.id)?.get(label) || 0, { totals: true, additionalStart: columns.length > predefined.length ? predefined.length : -1, statusFor: response => answerStatus(q, response) });
}
function addFhirReleaseMatrix(card, rows) {
  const fhirRows = rows.filter(response => answerSelection(response, 'standards').includes('0') || (response.answers.standards || '').split('\n').includes('HL7 FHIR'));
  if (!fhirRows.length) return;
  const releases = ['R2', 'R3', 'R4', 'R4B', 'R5', 'Other'];
  const selectedFor = response => {
    const answer = response.answer_data?.standards || {};
    if (Array.isArray(answer.followups?.['0'])) return answer.followups['0'];
    const legacy = String(answer.details?.['0'] || '').trim();
    return legacy ? [releases.includes(legacy) ? legacy : 'Other'] : [];
  };
  card.append(node('h3', 'Primary FHIR release used in production'));
  vendorTable(card, releases, fhirRows, (response, label) => selectedFor(response).includes(label) ? 1 : 0, { totals: true });
  const other = fhirRows.filter(response => selectedFor(response).includes('Other'));
  if (other.length) {
    const list = node('dl', undefined, 'open-answers');
    for (const response of sortedVendors(other)) {
      list.append(node('dt', `${response.provider} · response #${response.id}`));
      list.append(node('dd', response.answer_data?.standards?.details?.fhir_other || response.answer_data?.standards?.details?.['0'] || 'Other release not specified'));
    }
    card.append(node('h4', 'Other FHIR releases'), list);
  }
}
function addHl7v2Matrix(card, rows) {
  const v2Rows = rows.filter(response => answerSelection(response, 'standards').includes('1'));
  if (!v2Rows.length) return;
  const types = ['ADT', 'ORM', 'ORU', 'OML', 'MDM', 'SIU', 'DFT', 'BAR', 'RDE', 'RAS', 'VXU', 'Other', 'Not sure'];
  card.append(node('h3', 'HL7 v2 message types supported'));
  vendorTable(card, types, v2Rows, (response, label) => (response.answer_data?.standards?.followups?.['1'] || []).includes(label) ? 1 : 0, { totals: true });
  const other = v2Rows.filter(response => (response.answer_data?.standards?.followups?.['1'] || []).includes('Other'));
  if (other.length) {
    const list = node('dl', undefined, 'open-answers');
    for (const response of sortedVendors(other)) {
      list.append(node('dt', `${response.provider} · response #${response.id}`));
      list.append(node('dd', response.answer_data?.standards?.details?.hl7v2_other || 'Not specified'));
    }
    card.append(node('h4', 'Other HL7 v2 message types'), list);
  }
}
function addCertificationsTable(card, rows, q) {
  card.append(node('h3', 'Certification / assessment details'));
  const entries = sortedVendors(rows).flatMap(response => Object.entries(response.answer_data?.certifications?.certification_details || {}).map(([index, detail]) => ({ response, label: q.options?.[Number(index)] || `Selection ${index}`, detail })));
  if (!entries.length) { card.append(node('p', 'No certification details reported.', 'muted')); return; }
  const scroll = node('div', undefined, 'matrix-scroll');
  const table = node('table', undefined, 'answer-matrix');
  const head = node('thead'); const header = node('tr');
  ['Provider / submission', 'Certification / assessment', 'Name', 'Scope', 'Valid until'].forEach(label => header.append(node('th', label)));
  head.append(header); table.append(head);
  const body = node('tbody');
  for (const { response, label, detail } of entries) {
    const row = node('tr');
    row.append(node('th', `${response.provider} · #${response.id}`), node('td', label), node('td', detail.name || '—'), node('td', (detail.scopes || []).map(value => value === 'other' ? `Other: ${detail.scope_other || 'not specified'}` : value === 'solution' ? 'Solution or product' : 'Organization').join(', ') || '—'), node('td', detail.valid_until || 'Not specified'));
    body.append(row);
  }
  table.append(body); scroll.append(table); card.append(scroll);
}
function addImplementationRequirements(card, rows) {
  const noRows = rows.filter(response => answerSelection(response, 'requirements').includes('1'));
  if (!noRows.length) return;
  // Keep stored values stable; retired ADT (1) is not a current answer option.
  const options = ['Integration with CIS/HIS', 'Integration with patient administration/ADT', 'Identity/SSO integration', 'Other clinical-system integrations', 'Data migration/import', 'Hospital-specific interface development', 'Vendor-specific customization/development', 'Local infrastructure/components', 'Clinical workflow/process configuration', 'Other'];
  const visibleOptions = options.filter((_label, index) => index !== 1);
  card.append(node('h3', 'What is typically required if standard configuration is insufficient?'));
  vendorTable(card, visibleOptions, noRows, (response, label) => (response.answer_data?.requirements?.followups?.['1'] || []).includes(String(options.indexOf(label))) ? 1 : 0, { totals: true });
  const other = noRows.filter(response => (response.answer_data?.requirements?.followups?.['1'] || []).includes('9'));
  if (other.length) {
    const list = node('dl', undefined, 'open-answers');
    for (const response of sortedVendors(other)) list.append(node('dt', `${response.provider} · #${response.id}`), node('dd', response.answer_data?.requirements?.details?.requirements_other || 'Not specified'));
    card.append(node('h4', 'Other requirements'), list);
  }
}
function addTestingEventTable(card, rows) {
  const reported = rows.filter(response => answerSelection(response, 'interoperabilityTesting').includes('0') || String(response.answers.interoperabilityTesting || '').startsWith('Yes – please specify'));
  if (!reported.length) return;
  card.append(node('h3', 'Interoperability testing events'));
  const scroll = node('div', undefined, 'matrix-scroll');
  const table = node('table', undefined, 'answer-matrix');
  const head = node('thead'); const heading = node('tr');
  for (const label of ['Provider / submission', 'Event', 'Year', 'Tested profiles / use cases', 'Outcome / result']) heading.append(node('th', label));
  head.append(heading); table.append(head);
  const body = node('tbody');
  for (const response of sortedVendors(reported)) {
    const events = response.answer_data?.interoperabilityTesting?.testing_events || [];
    for (const event of events.length ? events : [null]) {
      const row = node('tr');
      const legacy = response.answer_data?.interoperabilityTesting?.details?.['0'] || '';
      row.append(
        node('th', `${response.provider} / ${response.solution || 'Unnamed solution'} · #${response.id}`),
        node('td', event ? event.event === 'Other' ? event.event_other : event.event || '—' : legacy || 'Earlier free-text answer'),
        node('td', event?.year || '—'),
        node('td', event?.profiles || '—'),
        node('td', event ? event.outcome === 'Other' ? event.outcome_other : event.outcome || '—' : 'Not collected separately'),
      );
      body.append(row);
    }
  }
  table.append(body); scroll.append(table); card.append(scroll);
}
function addRowMatrix(card, q, eligible) {
  const columns = (q.options || []).filter(label => label !== otherOption(q));
  card.append(node('p', q.kind === 'costs' ? 'Each cell shows the cost classification reported for that item.' : 'Each cell shows the answer reported for that item.', 'muted'));
  vendorTable(card, columns, eligible, (response, label) => {
    const line = (response.answers[q.id] || '').split('\n').find(value => value.startsWith(label + ': '));
    return line ? line.slice(label.length + 2) : '';
  }, { statusFor: response => answerStatus(q, response) });
}
function addOfferingMatrices(card, q, eligible) {
  const records = clinicalRecords(eligible);
  for (const [heading, field, predefined] of [
    ['Functional areas by provider', 'functions', (q.options || []).filter(label => label !== otherOption(q))],
    ['Specialties by provider', 'specialties', (data.clinical_specialties || []).filter(label => !/^Other\b/i.test(label))],
  ]) {
    const observed = new Set(records.flatMap(record => record[field]));
    const additional = [...observed].filter(label => !predefined.includes(label)).sort();
    const columns = [...predefined, ...additional];
    card.append(node('h3', heading));
    card.append(node('p', 'A tick means this provider reported at least one offering in the area. The total counts providers.', 'muted'));
    vendorTable(card, columns, eligible, (response, label) => records.some(record => record.response.id === response.id && record[field].includes(label)) ? 1 : 0, {
      totals: true,
      additionalStart: additional.length ? predefined.length : -1,
      statusFor: response => answerStatus(q, response),
    });
  }
}
function questionChart(q, rows) {
  const card = node('article', undefined, 'card');
  card.id = 'analysis-question-' + q.id;
  card.append(node('h2', q.legacy ? `Earlier version. ${q.label}` : `Q${q.number}. ${q.label}`));
  const coverage = coverageFor(q, rows);
  const answered = coverage.answered;
  const asked = [...answered, ...coverage.unanswered];
  const eligible = [...asked, ...coverage.notRecorded];
  const labels = [
    `${eligible.length} eligible / shown`, `${answered.length} answered`, `${coverage.unanswered.length} unanswered`,
    `${coverage.notApplicable.length} not applicable`, `${coverage.screenUnanswered.length} screening unanswered`,
    `${coverage.earlierForm.length} earlier form`, `${coverage.earlierRouting.length} earlier routing`, `${coverage.retiredForm.length} retired question`,
    `${coverage.notRecorded.length} not recorded`,
  ];
  card.append(node('p', labels.filter((label, index) => index < 3 || !label.startsWith('0 ')).join(' · '), 'coverage'));
  const groupedNote = groupedOtherNote(q, answered);
  if (groupedNote) card.append(groupedNote);
  card.append(node('p', `Answered by: ${answered.length ? sortedVendors(answered).map(response => `${response.provider} (#${response.id})`).join(', ') : 'No providers yet'}`, 'respondents'));
  if (q.kind === 'offerings') {
    addOfferingMatrices(card, q, eligible);
    card.append(node('h3', 'Reported products and modules'));
    addClinicalCatalog(card, rows);
  } else if (q.id === 'apiAccess') {
    const ranked = (q.options || []).filter(option => option !== otherOption(q));
    const groups = new Map(ranked.map(label => [label, []]));
    const mappings = new Map(data.other_groupings.filter(item => item.question_id === q.id).map(item => [item.answer, item.group]));
    const unplaced = [];
    for (const response of answered) {
      const saved = response.answer_data?.apiAccess?.selected?.[0];
      const selected = /^\d+$/.test(String(saved)) ? Number(saved) : (q.options || []).findIndex(label => response.answers.apiAccess === label || response.answers.apiAccess?.startsWith(label + ': '));
      const chosen = (q.options || [])[selected];
      if (chosen && groups.has(chosen)) addGroup(groups, chosen, response);
      else {
        const raw = otherItems(q, response)[0];
        const assigned = raw ? mappings.get(normalizeOther(raw)) : undefined;
        if (assigned && groups.has(assigned)) addGroup(groups, assigned, response);
        else if (assigned !== NOTE_GROUP) unplaced.push(response);
      }
    }
    card.append(node('p', 'Broad documented access or exchange is at the top; no documented interfaces/APIs is at the bottom. Administrators place Other answers on this scale.', 'muted'));
    const spectrum = node('div', undefined, 'access-spectrum');
    addChart(spectrum, groups, answered.length); card.append(spectrum);
    if (unplaced.length) card.append(node('p', `${unplaced.length} Other ${unplaced.length === 1 ? 'answer awaits' : 'answers await'} placement on the scale.`, 'muted'));
  } else if (q.kind === 'text') {
    addChart(card, new Map([
      ['Answer provided', answered], ['Unanswered', asked.filter(r => !r.answers[q.id]?.trim())],
    ]), asked.length);
    if (answered.length) {
      card.append(node('h3', 'Answers by provider'));
      const list = node('dl', undefined, 'open-answers');
      for (const response of answered) {
        list.append(node('dt', `${response.provider}${response.solution ? ' / ' + response.solution : ''} · response #${response.id}`));
        list.append(node('dd', response.answers[q.id]));
      }
      card.append(list);
    }
  } else if (q.kind === 'capabilities' || q.kind === 'costs') {
    addRowMatrix(card, q, eligible);
  } else if (q.kind === 'multi') {
    addMultiMatrix(card, q, eligible);
    if (q.id === 'standards') { addFhirReleaseMatrix(card, answered); addHl7v2Matrix(card, answered); }
    if (q.id === 'certifications') addCertificationsTable(card, answered, q);
  } else {
    const groups = new Map((q.options || []).filter(label => label !== otherOption(q)).map(label => [label, []]));
    const optionsByLength = [...(q.options || [])].sort((a, b) => b.length - a.length);
    const mappings = new Map(data.other_groupings.filter(item => item.question_id === q.id).map(item => [item.answer, item.group]));
    for (const r of answered) {
      if (q.kind === 'single') {
        const text = r.answers[q.id].trim();
        const selected = answerSelection(r, q.id)[0];
        const firstLine = text.split('\n')[0];
        const option = /^\d+$/.test(String(selected)) ? q.options?.[Number(selected)] : optionsByLength.find(label => firstLine === label || firstLine.startsWith(label + ': '));
        if (option === otherOption(q)) {
          const raw = otherItems(q, r)[0];
          if (!raw) addGroup(groups, 'Other', r);
          else {
            const key = normalizeOther(raw);
            const group = mappings.get(key);
            if (group !== NOTE_GROUP) addGroup(groups, group ? `Other: ${group}` : 'Other', r);
          }
        } else addGroup(groups, option || `Historical answer: ${text}`, r);
        continue;
      }
      // Follow-up descriptions can span lines. Only option boundaries count as votes.
      const lines = r.answers[q.id].split('\n');
      let hasMatch = false;
      for (const line of lines) {
        const option = optionsByLength.find(label => line === label || line.startsWith(label + ': '));
        if (option) { if (option !== otherOption(q)) addGroup(groups, option, r); hasMatch = true; }
        else if (!hasMatch && line.trim()) addGroup(groups, `Historical answer: ${line}`, r);
        if (q.kind === 'single' && hasMatch) break;
      }
    }
    addPie(card, groups);
    if (q.id === 'interoperabilityTesting') addTestingEventTable(card, answered);
    if (q.id === 'requirements') addImplementationRequirements(card, answered);
  }
  if (q.kind !== 'offerings') addOtherAnswers(card, q, answered, asked.length);
  return card;
}
const sectionNames = {
  '1.1': 'Interoperability and openness', '1.2': 'Solution capabilities', '1.3': 'Security',
  '1.4': 'Governance', '1.5': 'Cost and business model', '2.1': 'CIS third-party ecosystem',
  '2.2': 'External application integration', '2.3': 'Clinical data capabilities and use',
  '2.4': 'Clinical records and patient data', '2.5': 'HCP-facing solutions',
  '2.6': 'Data and interoperability', '2.7': 'Patient-facing solutions',
  '2.8': 'Implementation and migration', '2.9': 'Hospital-wide rollout and migration',
  '2.10': 'Integration requirements',
};
const openSections = new Set(['1.1']);
function filteredRows() {
  const rows = mode.value === 'latest_product' ? productGroups(data.responses).map(group => group.rows[0]) : data.responses;
  return rows.filter(r => (!provider.value || r.provider === provider.value) && (!scope.value || r.scopes.includes(scope.value)));
}
function addSummaryMetric(parent, value, title, detail) {
  const metric = node('div', undefined, 'summary-metric');
  metric.append(node('strong', String(value)), node('span', title));
  if (detail) metric.append(node('small', detail));
  parent.append(metric);
}
const figureChoice = (id, ...labels) => ({ id, labels });
const figureSpecs = {
  documentedApis: { label: 'Documented APIs', terms: [figureChoice('apiTypes', 'Standards-based REST APIs (e.g. HL7 FHIR)', 'openEHR API', 'Proprietary REST APIs', 'Other documented APIs')] },
  fhirStandard: { label: 'HL7 FHIR', terms: [figureChoice('standards', 'HL7 FHIR')] },
  independentDevelopment: { label: 'Independent third-party development', scope: 'A', terms: [figureChoice('developerIndependence', 'Yes, independently', 'Yes, after registration/approval by the vendor')] },
  sandbox: { label: 'Sandbox / test environment', scope: 'A', terms: [figureChoice('developerResources', 'Sandbox/test environment')] },
  apiWriteBack: { label: 'Write-back via documented APIs', scope: 'A', terms: [figureChoice('thirdPartyIntegration', 'Write-back through documented APIs')] },
  smart: { label: 'SMART on FHIR', terms: [figureChoice('appIntegrationStandards', 'SMART on FHIR')] },
  cloud: { label: 'At least one cloud deployment option', terms: [figureChoice('deployment', 'Private cloud', 'Public cloud', 'Vendor-hosted/SaaS', 'Hybrid deployment')] },
  swissResidency: { label: 'All patient data can remain in Switzerland', terms: [figureChoice('switzerland', 'Yes', 'Yes, but subject to specific deployment/hosting model')] },
  onPremise: { label: 'Customer on-premise', terms: [figureChoice('deployment', 'Customer on-premise')] },
  privateCloud: { label: 'Private cloud', terms: [figureChoice('deployment', 'Private cloud')] },
  publicCloud: { label: 'Public cloud', terms: [figureChoice('deployment', 'Public cloud')] },
  saas: { label: 'Vendor-hosted / SaaS', terms: [figureChoice('deployment', 'Vendor-hosted/SaaS')] },
  hybrid: { label: 'Hybrid', terms: [figureChoice('deployment', 'Hybrid deployment')] },
  exitProcess: { label: 'Contractually defined exit / transition process', terms: [figureChoice('transition', 'Contractually defined exit/transition process')] },
  recordExport: { label: 'Complete structured / vendor-neutral patient-record export', terms: [figureChoice('export', 'Yes, complete export in standardized/vendor-neutral formats')] },
  reusableContent: { label: 'Customer can independently reuse configurations / content', terms: [figureChoice('rights', 'Customer retains rights and can export/reuse them independently of the solution')] },
  vendorMigration: { label: 'Migration requires vendor-specific conversion / services', terms: [figureChoice('migration', 'Migration generally requires substantial custom development / conversion'), figureChoice('export', 'Export requires vendor-specific migration/conversion services')] },
  fhirModel: { label: 'FHIR resources / profiles', terms: [figureChoice('clinicalModels', 'HL7 FHIR resources/profiles')] },
  snomed: { label: 'SNOMED CT', terms: [figureChoice('terminologies', 'SNOMED CT')] },
  loinc: { label: 'LOINC', terms: [figureChoice('terminologies', 'LOINC')] },
  openEhr: { label: 'openEHR archetypes / templates', terms: [figureChoice('clinicalModels', 'openEHR archetypes/templates')] },
  omop: { label: 'OMOP Common Data Model', terms: [figureChoice('clinicalModels', 'OMOP Common Data Model')] },
  researchApi: { label: 'Research APIs / data extraction', terms: [figureChoice('research', 'Research APIs/data extraction')] },
  deidentification: { label: 'De-identification / pseudonymisation', terms: [figureChoice('research', 'De-identification/pseudonymisation tools')] },
  secondaryGovernance: { label: 'Secondary-use governance', terms: [figureChoice('secondary', 'Patient consent management', 'Purpose/data-use restrictions', 'Role/project-based data access', 'Audit trail of secondary data use')] },
  clinicalDocumentation: { label: 'Clinical documentation', scope: 'A', kind: 'coreFunction', coreFunction: 'Clinical documentation', terms: [figureChoice('clinicalCapabilities')] },
  medicationManagement: { label: 'Medication management', scope: 'A', kind: 'coreFunction', coreFunction: 'Medication management', terms: [figureChoice('clinicalCapabilities')] },
  nursingWorkflows: { label: 'Nursing workflows', scope: 'A', kind: 'coreFunction', coreFunction: 'Nursing documentation / workflows', terms: [figureChoice('clinicalCapabilities')] },
  scheduling: { label: 'Scheduling / resources', scope: 'A', kind: 'coreFunction', coreFunction: 'Scheduling / resource planning', terms: [figureChoice('clinicalCapabilities')] },
  wardManagement: { label: 'Ward management', scope: 'A', kind: 'coreFunction', coreFunction: 'Ward management', terms: [figureChoice('clinicalCapabilities')] },
  decisionSupport: { label: 'Clinical decision support', scope: 'A', kind: 'coreFunction', coreFunction: 'Clinical decision support', terms: [figureChoice('clinicalCapabilities')] },
  automaticReuse: { label: 'Automatic reuse / pre-population within the CIS', scope: 'A', coreDocumentation: true, terms: [figureChoice('documentationMethods', 'Automatic reuse/pre-population of information entered elsewhere in the CIS')] },
  specialtyWorkflows: { label: 'Specialty-specific workflows', scope: 'A', coreDocumentation: true, terms: [figureChoice('documentationMethods', 'Specialty-specific documentation templates/workflows')] },
  speechToText: { label: 'Speech-to-text', scope: 'A', coreDocumentation: true, terms: [figureChoice('documentationMethods', 'Speech-to-text')] },
  ambientAi: { label: 'Ambient AI documentation', scope: 'A', coreDocumentation: true, terms: [figureChoice('documentationMethods', 'Ambient AI documentation')] },
  automatedLetters: { label: 'Automated letters / reports', scope: 'A', coreDocumentation: true, terms: [figureChoice('documentationMethods', 'Automatic generation of letters/reports')] },
  shortcuts: { label: 'Shortcuts / macros', scope: 'A', coreDocumentation: true, terms: [figureChoice('documentationMethods', 'Configurable shortcuts/macros/favourites')] },
  coreVendors: { label: 'Core CIS', scope: 'A', kind: 'scopeCount', terms: [] },
  specialistVendors: { label: 'Specialized clinical', scope: 'B', kind: 'scopeCount', terms: [] },
  patientVendors: { label: 'Patient-facing', scope: 'D', kind: 'scopeCount', terms: [] },
  integrationEngine: { label: 'Integration engine', scope: 'C', kind: 'count', terms: [figureChoice('dataCapabilities', 'Integration engine')] },
  apiManagement: { label: 'API management', scope: 'C', kind: 'count', terms: [figureChoice('dataCapabilities', 'API management / gateway')] },
  orchestration: { label: 'Workflow / orchestration', scope: 'C', kind: 'count', terms: [figureChoice('dataCapabilities', 'Workflow / orchestration')] },
  clinicalRepository: { label: 'Clinical data repository', scope: 'C', kind: 'count', terms: [figureChoice('dataCapabilities', 'Clinical data repository / longitudinal health record')] },
  fhirServer: { label: 'FHIR server', scope: 'C', kind: 'count', terms: [figureChoice('dataCapabilities', 'FHIR server')] },
  mpi: { label: 'MPI / identity', scope: 'C', kind: 'count', terms: [figureChoice('dataCapabilities', 'Master patient index / identity management')] },
  terminologyService: { label: 'Terminology service', scope: 'C', kind: 'count', terms: [figureChoice('dataCapabilities', 'Terminology service')] },
  analyticsWarehouse: { label: 'Analytics / warehouse', scope: 'C', kind: 'count', terms: [figureChoice('dataCapabilities', 'Data warehouse / analytics platform')] },
  vendorNeutralArchive: { label: 'Vendor-neutral archive', scope: 'C', kind: 'count', terms: [figureChoice('dataCapabilities', 'Vendor-neutral archive')] },
  researchSecondary: { label: 'Research / secondary use', scope: 'C', kind: 'count', terms: [figureChoice('research', 'Research APIs/data extraction', 'De-identification/pseudonymisation tools'), figureChoice('secondary', 'Patient consent management', 'Purpose/data-use restrictions', 'Role/project-based data access', 'Audit trail of secondary data use')] },
  iso27001: { label: 'ISO/IEC 27001', terms: [figureChoice('certifications', 'ISO/IEC 27001')] },
  medicalConformity: { label: 'Medical device conformity where applicable', excludeNotApplicable: true, terms: [figureChoice('certifications', 'Medical device conformity under Swiss MedDO / EU MDR, where applicable')] },
  eprConformity: { label: 'EPR/EPD-related conformity where applicable', excludeNotApplicable: true, terms: [figureChoice('certifications', 'EPR/EPD-related certification or conformity assessment, where applicable')] },
  testing: { label: 'Relevant interoperability testing reported', terms: [figureChoice('interoperabilityTesting', 'Yes – please specify')] },
  anyCertification: { label: 'Any relevant certification / attestation', terms: [figureChoice('certifications', 'ISO/IEC 27001', 'ISO 9001', 'ISO 13485', 'Medical device conformity under Swiss MedDO / EU MDR, where applicable', 'EPR/EPD-related certification or conformity assessment, where applicable', 'Other healthcare-specific certification/conformity assessment', 'Other information-security certification/attestation')] },
};
const presentationSections = [
  { slide: 3, title: 'Interoperability and openness', keys: ['documentedApis', 'fhirStandard', 'independentDevelopment', 'sandbox', 'apiWriteBack', 'smart'] },
  { slide: 4, title: 'Deployment and Swiss data residency', keys: ['cloud', 'swissResidency', 'onPremise', 'privateCloud', 'publicCloud', 'saas', 'hybrid'], note: 'Swiss residency is asked only when a solution retains patient information. Conditional Yes answers count as capable under the stated hosting model.' },
  { slide: 5, title: 'Data portability and vendor independence', keys: ['exitProcess', 'recordExport', 'reusableContent', 'vendorMigration'], note: 'Record export is asked when Q6 reports persistent clinical-data storage without limiting it to specific data or documents. Migration dependence includes either a vendor-specific record export or a CIS migration approach requiring substantial custom conversion.' },
  { slide: 6, title: 'Structured and reusable clinical data', keys: ['fhirModel', 'snomed', 'loinc', 'openEhr', 'omop', 'researchApi', 'deidentification', 'secondaryGovernance'], note: 'These questions are available to the relevant solution categories. Explicit None or Not applicable answers remain separate from missing answers.' },
  { slide: 7, title: 'HCP-facing solutions', keys: ['clinicalDocumentation', 'medicationManagement', 'nursingWorkflows', 'scheduling', 'wardManagement', 'decisionSupport', 'automaticReuse', 'specialtyWorkflows', 'speechToText', 'ambientAi', 'automatedLetters', 'shortcuts'], note: 'Functional coverage counts core CIS offerings. Documentation methods are reported at submission level; for products assigned both A and B, the answer may also describe specialized functions.' },
  { slide: 8, title: 'Existing ecosystem building blocks', keys: ['coreVendors', 'specialistVendors', 'patientVendors', 'integrationEngine', 'apiManagement', 'orchestration', 'clinicalRepository', 'fhirServer', 'mpi', 'terminologyService', 'analyticsWarehouse', 'vendorNeutralArchive', 'researchSecondary'], note: 'These are distinct product counts. A product may appear in several building blocks. Data capabilities come from category C; research/secondary use is shown when Q6 reports persistent clinical data storage. Unanswered capability questions are not treated as a negative response.' },
  { slide: 9, title: 'Security, certification and Swiss readiness', keys: ['iso27001', 'medicalConformity', 'eprConformity', 'testing'], note: 'Medical device and EPR/EPD rows exclude products marked Not applicable. Certificate scope and validity remain in the detailed answers.' },
  { slide: 10, title: 'Overall findings', keys: ['fhirStandard', 'documentedApis', 'independentDevelopment', 'sandbox', 'cloud', 'swissResidency', 'recordExport', 'exitProcess', 'clinicalDocumentation', 'automaticReuse', 'anyCertification', 'testing'] },
];
const questionById = new Map(data.questions.map(question => [question.id, question]));
function vendorGroups(rows) {
  const groups = new Map();
  for (const response of rows) {
    const key = normalizeOther(response.provider) || 'response:' + response.id;
    if (!groups.has(key)) groups.set(key, { key, name: response.provider || 'Unnamed provider', rows: [] });
    groups.get(key).rows.push(response);
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
}
function productGroups(rows) {
  const groups = new Map();
  const newestFirst = [...rows].sort((a, b) =>
    ((Date.parse(b.submitted) || 0) - (Date.parse(a.submitted) || 0)) || b.id - a.id);
  for (const response of newestFirst) {
    const provider = normalizeOther(response.provider || '');
    const solution = normalizeOther(response.solution || '');
    // Missing historical names must not accidentally merge unrelated responses.
    const key = provider && solution ? JSON.stringify([provider, solution]) : 'response:' + response.id;
    if (groups.has(key)) continue;
    const name = `${response.solution || 'Unnamed product'} — ${response.provider || 'Unnamed provider'}${provider && solution ? '' : ' · #' + response.id}`;
    groups.set(key, { key, name, rows: [response] });
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
}
function choiceSelected(response, term) {
  const question = questionById.get(term.id);
  if (!question) return false;
  return term.labels.some(label => {
    const index = (question.options || []).indexOf(label);
    return index >= 0 && answerSelection(response, term.id).includes(String(index));
  }) || manualCounts(question, response).some(entry => term.labels.includes(entry.group));
}
function coreFunctionSelected(response, functionName) {
  const offerings = response.answer_data?.clinicalCapabilities?.offerings || [];
  return offerings.some(offering => offering.kind === 'core' &&
    [...(offering.functions || []), ...(offering.other_functions || [])]
      .some(value => normalizeOther(String(value)) === normalizeOther(functionName)));
}
function figureMatches(spec, response) {
  if (spec.kind === 'coreFunction') return coreFunctionSelected(response, spec.coreFunction);
  return spec.terms.some(term => choiceSelected(response, term));
}
function figureResult(spec, groups) {
  const matched = [];
  const answered = [];
  const missing = [];
  const routingUnknown = [];
  for (const vendor of groups) {
    let candidates = vendor.rows.filter(response =>
      (!spec.scope || response.scopes.includes(spec.scope)) &&
      (!spec.coreDocumentation || coreFunctionSelected(response, 'Clinical documentation'))
    );
    if (!candidates.length) continue;
    if (spec.kind === 'scopeCount') { matched.push(vendor.name); continue; }
    if (spec.kind === 'count') {
      const statuses = candidates.flatMap(response => spec.terms.map(term => answerStatus(questionById.get(term.id), response)));
      if (statuses.includes('answered')) answered.push(vendor.name);
      else if (statuses.some(status => ['unanswered', 'notRecorded'].includes(status))) missing.push(vendor.name);
      else if (statuses.includes('screenUnanswered')) routingUnknown.push(vendor.name);
      if (candidates.some(response => figureMatches(spec, response))) matched.push(vendor.name);
      continue;
    }
    if (spec.excludeNotApplicable)
      candidates = candidates.filter(response => !choiceSelected(response, figureChoice('certifications', 'Not applicable')));
    if (!candidates.length) continue;
    const statuses = candidates.flatMap(response => spec.terms.map(term => answerStatus(questionById.get(term.id), response)));
    if (!statuses.some(status => ['answered', 'unanswered', 'notRecorded'].includes(status))) {
      if (statuses.includes('screenUnanswered')) routingUnknown.push(vendor.name);
      continue;
    }
    if (statuses.includes('answered')) {
      answered.push(vendor.name);
      if (candidates.some(response => figureMatches(spec, response))) matched.push(vendor.name);
    } else missing.push(vendor.name);
  }
  return { matched, answered, missing, routingUnknown, eligible: answered.length + missing.length };
}
function showQuestion(questionId) {
  setActiveTab('charts');
  const card = document.getElementById('analysis-question-' + questionId);
  if (!card) return;
  const section = card.closest('details');
  if (section) section.open = true;
  card.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function figureRow(key, groups) {
  const spec = figureSpecs[key];
  const result = figureResult(spec, groups);
  const row = node('tr');
  row.append(node('td', spec.label));
  const value = node('td', undefined, 'figure-value');
  if (spec.kind === 'count' || spec.kind === 'scopeCount') {
    value.append(node('span', (spec.kind === 'count' ? result.answered.length : groups.length) ? result.matched.length + ' products' : '—'));
  } else if (result.answered.length) {
    value.append(node('span', result.matched.length + ' / ' + result.eligible));
  } else value.append(node('span', '—'));
  row.append(value);
  const coverage = node('td', undefined, 'figure-coverage');
  if (spec.kind === 'count' || spec.kind === 'scopeCount') {
    coverage.append(node('span', spec.kind === 'scopeCount' ? 'Distinct products' : result.answered.length + ' answered · ' + result.missing.length + ' missing' + (result.routingUnknown.length ? ' · ' + result.routingUnknown.length + ' routing unknown' : '')));
  } else {
    coverage.append(node('span', result.answered.length + ' answered · ' + result.missing.length + ' missing of ' + result.eligible + ' eligible' + (result.routingUnknown.length ? ' · ' + result.routingUnknown.length + ' routing unknown' : '')));
  }
  const vendorDetails = node('details', undefined, 'figure-vendors');
  vendorDetails.append(node('summary', 'Show products'));
  vendorDetails.append(node('p', 'Counted: ' + (result.matched.join(', ') || 'None')));
  if (spec.kind !== 'scopeCount')
    vendorDetails.append(node('p', 'Answer missing: ' + (result.missing.join(', ') || 'None')));
  if (result.routingUnknown.length)
    vendorDetails.append(node('p', 'Screening answer missing: ' + result.routingUnknown.join(', ')));
  coverage.append(vendorDetails);
  row.append(coverage);
  const source = node('td', undefined, 'figure-source');
  if (spec.terms.length) {
    for (const term of spec.terms) {
      const question = questionById.get(term.id);
      if (!question) continue;
      const button = node('button', 'Q' + question.number);
      button.type = 'button';
      button.setAttribute('aria-label', 'Open question ' + question.number + ': ' + question.label);
      button.addEventListener('click', () => showQuestion(term.id));
      source.append(button, node('span', ' '));
    }
  } else source.append(node('span', 'Solution category'));
  row.append(source);
  return row;
}
function figureTable(rows, labels = ['Measure', 'Figure', 'Response coverage', 'Source']) {
  const table = node('table', undefined, 'figure-table');
  const head = node('thead');
  const headings = node('tr');
  for (const label of labels) headings.append(node('th', label));
  head.append(headings); table.append(head);
  const body = node('tbody');
  rows.forEach(row => body.append(row));
  table.append(body);
  return table;
}
function matchedVendorGroups(vendor, groups) {
  const names = new Set([vendor.provider, vendor.match_name, ...(vendor.linked_names || [])].filter(Boolean).map(normalizeOther));
  return groups.filter(group => names.has(group.key));
}
const vendorSearchText = value => String(value).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function vendorNameScore(query, name) {
  if (!query) return 1;
  if (!name) return 0;
  if (name === query) return 1;
  if (name.includes(query) || query.includes(name)) return 0.9;
  if (query.length < 3) return 0;
  const queryWords = query.split(' ');
  const words = name.split(' ');
  const overlap = queryWords.filter(word => words.includes(word)).length / Math.max(words.length, queryWords.length);
  let previous = Array.from({ length: name.length + 1 }, (_, index) => index);
  for (let row = 1; row <= query.length; row++) {
    const current = [row];
    for (let column = 1; column <= name.length; column++) {
      current[column] = Math.min(current[column - 1] + 1, previous[column] + 1,
        previous[column - 1] + Number(query[row - 1] !== name[column - 1]));
    }
    previous = current;
  }
  return Math.max(overlap, 1 - previous[name.length] / Math.max(query.length, name.length));
}
function searchVendors(query, vendors) {
  const text = vendorSearchText(query);
  return vendors.map(vendor => ({ vendor, score: Math.max(...[vendor.provider, vendor.match_name, ...(vendor.linked_names || [])].filter(Boolean).map(name => vendorNameScore(text, vendorSearchText(name)))) }))
    .filter(item => item.score >= 0.45)
    .sort((a, b) => b.score - a.score || a.vendor.provider.localeCompare(b.vendor.provider))
    .slice(0, 8).map(item => item.vendor);
}
function unmatchedVendorEditor(group, vendors, error) {
  const section = node('section', undefined, 'outreach-link-entry');
  section.append(node('h4', group.name), node('p', `${group.rows.length} questionnaire response(s) · ${[...new Set(group.rows.map(row => row.solution).filter(Boolean))].join(', ') || 'Unnamed solution'}`, 'muted'));
  const label = node('label', 'Find an existing vendor');
  const input = node('input'); input.type = 'search'; input.value = group.name; input.placeholder = 'Type an organization name';
  label.append(input);
  const results = node('ul', undefined, 'outreach-link-results');
  const status = node('p', 'Choose a vendor from the suggestions, or search by another name.', 'muted');
  status.setAttribute('role', 'status');
  const link = node('button', 'Link to selected vendor'); link.type = 'button'; link.disabled = true;
  const add = node('button', 'Add vendor as new entry'); add.type = 'button';
  const actions = node('div', undefined, 'outreach-link-actions'); actions.append(link, add);
  let selected = null;
  const updateResults = () => {
    results.replaceChildren();
    const suggestions = searchVendors(input.value, vendors);
    for (const vendor of suggestions) {
      const item = node('li'); const choose = node('button', vendor.provider); choose.type = 'button';
      choose.setAttribute('aria-pressed', String(selected?.id === vendor.id));
      choose.addEventListener('click', () => {
        selected = vendor; link.disabled = false; status.textContent = `Selected: ${vendor.provider}`; updateResults();
      });
      item.append(choose); results.append(item);
    }
    if (!suggestions.length) results.append(node('li', 'No matching vendors. Try another name or add this organization as a new entry.', 'muted'));
  };
  input.addEventListener('input', () => {
    selected = null; link.disabled = true; status.textContent = 'Choose a vendor from the suggestions.'; updateResults();
  });
  const save = async action => {
    link.disabled = true; add.disabled = true; input.disabled = true; error.textContent = ''; status.textContent = 'Saving link…';
    try {
      await saveVendor({ action, response_id: group.rows[0].id, ...(action === 'link' ? { id: selected.id } : {}) });
      renderOutreach(); renderPresentation(data.responses);
    } catch (failure) {
      error.textContent = failure.message; status.textContent = failure.message;
      link.disabled = !selected; add.disabled = false; input.disabled = false;
    }
  };
  link.addEventListener('click', () => { if (selected) return save('link'); });
  add.addEventListener('click', () => save('create_from_submission'));
  updateResults(); section.append(label, results, status, actions); return section;
}
async function saveVendor(payload) {
  const response = await fetch(vendorUrl, {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
    body: JSON.stringify(payload),
  });
  const result = await response.json().catch(() => ({ error: 'Could not save vendor. Refresh the page and try again.' }));
  if (!response.ok) throw new Error(result.error || 'Could not save vendor.');
  if (payload.action === 'delete') {
    data.invitations = data.invitations.filter(item => item.id !== result.deleted_id);
    return result;
  }
  const index = data.invitations.findIndex(item => item.id === result.vendor.id);
  if (index < 0) data.invitations.push(result.vendor);
  else data.invitations[index] = result.vendor;
  return result.vendor;
}
function renderOutreach() {
  outreach.replaceChildren();
  const card = node('article', undefined, 'card');
  card.append(node('h2', 'Vendor outreach'));
  const groups = vendorGroups(data.submissions.filter(row => row.version === data.current_version));
  const categories = [{ value: '', label: 'Uncategorized' }, ...data.vendor_categories];
  const categoryLabels = new Map(categories.map(item => [item.value, item.label]));
  const categoryRank = new Map(categories.map((item, index) => [item.value, index]));
  const vendors = [...data.invitations].sort((a, b) =>
    (categoryRank.get(a.category) ?? 0) - (categoryRank.get(b.category) ?? 0) || a.provider.localeCompare(b.provider));
  const linked = new Set(vendors.flatMap(item => matchedVendorGroups(item, groups).map(group => group.key)));
  const unmatched = groups.filter(group => !linked.has(group.key));
  const summary = node('div', undefined, 'summary-grid');
  addSummaryMetric(summary, vendors.length, 'vendors listed', 'Add prospects below');
  addSummaryMetric(summary, vendors.filter(item => item.invitation_sent).length, 'invitations sent', 'Manually ticked');
  addSummaryMetric(summary, vendors.filter(item => matchedVendorGroups(item, groups).length || item.declined).length, 'heard back', 'Answered or declined');
  card.append(summary);
  const error = node('p', '', 'vendor-save-error'); error.setAttribute('role', 'alert');
  card.append(error);
  const filters = node('div', undefined, 'outreach-filters');
  const searchLabel = node('label', 'Find vendor'); const search = node('input'); search.type = 'search'; search.placeholder = 'Search names, emails or notes'; search.value = outreachSearch; searchLabel.append(search);
  const filterLabel = node('label', 'Show'); const filter = node('select');
  for (const [value, label] of [['all', 'All vendors'], ['not_invited', 'Invitation not sent'], ['waiting', 'Awaiting response'], ['reminded', 'Reminder sent'], ['declined', 'Declined'], ['answered', 'Answered questionnaire']]) {
    const option = node('option', label); option.value = value; filter.append(option);
  }
  filter.value = outreachFilter; filterLabel.append(filter);
  const categoryFilterLabel = node('label', 'Category'); const categoryFilter = node('select');
  const allCategory = node('option', 'All categories'); allCategory.value = 'all'; categoryFilter.append(allCategory);
  for (const item of categories) { const option = node('option', item.label); option.value = item.value; categoryFilter.append(option); }
  categoryFilter.value = outreachCategory; categoryFilterLabel.append(categoryFilter);
  filters.append(searchLabel, filterLabel, categoryFilterLabel); card.append(filters);
  const scroll = node('div', undefined, 'matrix-scroll');
  const table = node('table', undefined, 'outreach-table');
  const head = node('thead'); const heading = node('tr');
  ['Vendor', 'Invitation sent', 'Reminder sent', 'Declined', 'Questionnaire', 'Heard back', 'Details'].forEach(label => heading.append(node('th', label)));
  head.append(heading); table.append(head);
  const body = node('tbody');
  const visibleRows = [];
  const groupHeaders = new Map();
  let lastCategory = null;
  for (const vendor of vendors) {
    if (vendor.category !== lastCategory) {
      lastCategory = vendor.category;
      const groupRow = node('tr', undefined, 'outreach-group');
      const title = node('th', categoryLabels.get(vendor.category) || 'Uncategorized'); title.colSpan = 7;
      groupRow.append(title); body.append(groupRow); groupHeaders.set(vendor.category, groupRow);
    }
    const matches = matchedVendorGroups(vendor, groups);
    const answered = matches.length > 0;
    const row = node('tr');
    visibleRows.push({ row, vendor, answered });
    const vendorCell = node('td', undefined, 'outreach-vendor-name');
    vendorCell.append(node('strong', vendor.provider));
    const contact = node('small');
    if (vendor.contact_email) {
      const link = node('a', vendor.contact_email); link.href = `mailto:${vendor.contact_email}`; contact.append(link);
    } else contact.textContent = 'No contact email yet';
    vendorCell.append(contact); row.append(vendorCell);
    for (const field of ['invitation_sent', 'reminder_sent', 'declined']) {
      const cell = node('td');
      const checkbox = node('input'); checkbox.type = 'checkbox'; checkbox.checked = Boolean(vendor[field]);
      checkbox.setAttribute('aria-label', `${vendor.provider}: ${field.replaceAll('_', ' ')}`);
      checkbox.addEventListener('change', async () => {
        checkbox.disabled = true; error.textContent = '';
        try {
          const payload = { action: 'update', id: vendor.id, [field]: checkbox.checked };
          if (field === 'invitation_sent' && checkbox.checked) {
            const sender = await askInvitationSender(vendor);
            if (sender === null) { checkbox.checked = false; checkbox.disabled = false; return; }
            payload.invitation_sent_by = sender;
          }
          await saveVendor(payload);
          renderOutreach(); renderPresentation(data.responses);
        } catch (failure) {
          checkbox.checked = !checkbox.checked;
          error.textContent = failure.message;
          checkbox.disabled = false;
        }
      });
      cell.append(checkbox); row.append(cell);
    }
    const responseCell = node('td');
    responseCell.append(node('strong', answered ? `${matches.reduce((count, group) => count + group.rows.length, 0)} response(s)` : '—'));
    if (answered) for (const item of matches.flatMap(group => group.rows)) {
      const link = node('a', `${item.solution || 'Unnamed solution'} · ${new Date(item.submitted).toLocaleDateString()}`);
      link.href = `/admin/core/questionnaireresponse/${item.id}/change/`;
      const line = node('small'); line.append(link); responseCell.append(line);
    }
    row.append(responseCell);
    row.append(node('td', answered || vendor.declined ? '✓ Yes' : '—'));
    const detailsCell = node('td'); const details = node('details');
    details.append(node('summary', 'Edit details'));
    const form = node('form', undefined, 'outreach-details');
    const nameLabel = node('label', 'Vendor name'); const nameInput = node('input'); nameInput.value = vendor.provider; nameInput.maxLength = 200; nameInput.required = true; nameLabel.append(nameInput);
    const matchLabel = node('label', 'Name used in questionnaire'); const matchInput = node('input'); matchInput.value = vendor.match_name || ''; matchInput.maxLength = 200; matchInput.placeholder = 'Only if different'; matchLabel.append(matchInput);
    const categoryLabel = node('label', 'Category'); const categoryInput = node('select');
    for (const item of categories) { const option = node('option', item.label); option.value = item.value; categoryInput.append(option); }
    categoryInput.value = vendor.category || ''; categoryLabel.append(categoryInput);
    const notesLabel = node('label', 'Notes'); const notesInput = node('textarea'); notesInput.value = vendor.notes || ''; notesInput.maxLength = 3000; notesLabel.append(notesInput);
    const emailLabel = node('label', 'Vendor contact email'); const emailInput = node('input'); emailInput.type = 'email'; emailInput.value = vendor.contact_email || ''; emailInput.maxLength = 254; emailLabel.append(emailInput);
    const senderLabel = node('label', 'Invitation sent by'); const senderInput = node('input'); senderInput.value = vendor.invitation_sent_by || ''; senderInput.maxLength = 200; senderLabel.append(senderInput);
    const sentLabel = node('label', 'Invitation date and time'); const sentInput = node('input'); sentInput.type = 'datetime-local'; sentInput.value = localDateTime(vendor.invitation_sent_at); sentLabel.append(sentInput);
    const save = node('button', 'Save details'); save.type = 'submit';
    const remove = node('button', 'Delete vendor', 'vendor-delete-button'); remove.type = 'button';
    remove.addEventListener('click', async () => {
      if (!window.confirm(`Delete ${vendor.provider} from the outreach list? Questionnaire submissions will remain saved.`)) return;
      remove.disabled = true; error.textContent = '';
      try {
        await saveVendor({ action: 'delete', id: vendor.id });
        renderOutreach(); renderPresentation(data.responses);
      } catch (failure) { error.textContent = failure.message; remove.disabled = false; }
    });
    const actions = node('div', undefined, 'outreach-detail-actions'); actions.append(save, remove);
    form.append(nameLabel, emailLabel, categoryLabel, matchLabel, senderLabel, sentLabel, notesLabel, actions);
    if (vendor.linked_names?.length) {
      const links = node('div', undefined, 'outreach-manual-links');
      links.append(node('strong', 'Linked questionnaire organizations'));
      for (const name of vendor.linked_names) {
        const line = node('div'); const unlink = node('button', 'Remove manual link'); unlink.type = 'button';
        unlink.addEventListener('click', async () => {
          unlink.disabled = true; error.textContent = '';
          try {
            await saveVendor({ action: 'unlink', id: vendor.id, organization: name });
            renderOutreach(); renderPresentation(data.responses);
          } catch (failure) { error.textContent = failure.message; unlink.disabled = false; }
        });
        line.append(node('span', name), unlink); links.append(line);
      }
      details.append(links);
    }
    form.addEventListener('submit', async event => {
      event.preventDefault(); save.disabled = true; error.textContent = '';
      try {
        await saveVendor({ action: 'update', id: vendor.id, provider: nameInput.value, category: categoryInput.value, match_name: matchInput.value, notes: notesInput.value, contact_email: emailInput.value, invitation_sent_by: senderInput.value, invitation_sent_at: sentInput.value ? new Date(sentInput.value).toISOString() : null });
        renderOutreach(); renderPresentation(data.responses);
      } catch (failure) { error.textContent = failure.message; save.disabled = false; }
    });
    details.append(form); detailsCell.append(details); row.append(detailsCell);
    body.append(row);
  }
  table.append(body); scroll.append(table); card.append(scroll);
  const applyFilters = () => {
    outreachSearch = search.value.trim().toLowerCase(); outreachFilter = filter.value; outreachCategory = categoryFilter.value;
    let count = 0;
    for (const { row, vendor, answered } of visibleRows) {
      const searchMatch = `${vendor.provider} ${vendor.contact_email || ''} ${vendor.match_name || ''} ${(vendor.linked_names || []).join(' ')} ${vendor.invitation_sent_by || ''} ${vendor.notes || ''}`.toLowerCase().includes(outreachSearch);
      const statusMatch = outreachFilter === 'all' ||
        (outreachFilter === 'not_invited' && !vendor.invitation_sent) ||
        (outreachFilter === 'waiting' && vendor.invitation_sent && !vendor.declined && !answered) ||
        (outreachFilter === 'reminded' && vendor.reminder_sent) ||
        (outreachFilter === 'declined' && vendor.declined) ||
        (outreachFilter === 'answered' && answered);
      row.hidden = !(searchMatch && statusMatch && (outreachCategory === 'all' || vendor.category === outreachCategory));
      if (!row.hidden) count++;
    }
    for (const [category, groupRow] of groupHeaders) groupRow.hidden = !visibleRows.some(item => item.vendor.category === category && !item.row.hidden);
    filterCount.textContent = `${count} of ${vendors.length} vendors shown`;
  };
  const filterCount = node('p', '', 'muted'); card.append(filterCount);
  search.addEventListener('input', applyFilters); filter.addEventListener('change', applyFilters); categoryFilter.addEventListener('change', applyFilters); applyFilters();
  if (!vendors.length) card.append(node('p', 'No vendors have been added yet.', 'empty'));
  const addForm = node('form', undefined, 'outreach-add');
  addForm.append(node('h3', 'Add vendor'));
  const addNameLabel = node('label', 'Vendor name'); const addName = node('input'); addName.required = true; addName.maxLength = 200; addName.placeholder = 'Organization name'; addNameLabel.append(addName);
  const addCategoryLabel = node('label', 'Category'); const addCategory = node('select');
  for (const item of categories) { const option = node('option', item.label); option.value = item.value; addCategory.append(option); }
  addCategory.value = outreachCategory === 'all' ? '' : outreachCategory; addCategoryLabel.append(addCategory);
  const addMatchLabel = node('label', 'Name used in questionnaire (if different)'); const addMatch = node('input'); addMatch.maxLength = 200; addMatchLabel.append(addMatch);
  const addEmailLabel = node('label', 'Vendor contact email'); const addEmail = node('input'); addEmail.type = 'email'; addEmail.maxLength = 254; addEmailLabel.append(addEmail);
  const addButton = node('button', 'Add vendor'); addButton.type = 'submit';
  addForm.append(addNameLabel, addEmailLabel, addCategoryLabel, addMatchLabel, addButton);
  addForm.addEventListener('submit', async event => {
    event.preventDefault(); addButton.disabled = true; error.textContent = '';
    try {
      await saveVendor({ action: 'create', provider: addName.value, category: addCategory.value, match_name: addMatch.value, contact_email: addEmail.value });
      renderOutreach(); renderPresentation(data.responses);
    } catch (failure) { error.textContent = failure.message; addButton.disabled = false; }
  });
  card.append(addForm);
  if (unmatched.length) {
    const notice = node('div', undefined, 'outreach-unmatched');
    notice.append(node('h3', `${unmatched.length} questionnaire vendor(s) need linking`));
    notice.append(node('p', 'Search for an existing vendor and select it to link the questionnaire, or add the submitted organization as a new vendor.', 'muted'));
    for (const group of unmatched) notice.append(unmatchedVendorEditor(group, vendors, error));
    card.append(notice);
  }
  outreach.append(card);
}
// Sample composition: which product groups and functional areas the answers cover, gaps included.
function compositionSection(productRows) {
  const section = node('section', undefined, 'presentation-section');
  section.append(node('h2', 'Sample composition'));
  const names = list => sortedVendors(list).map(productLabel).join('\n');
  const cell = (list, cls) => { const td = node('td', String(list.length), cls || 'figure-value'); if (list.length) td.title = names(list); else td.classList.add('zero'); return td; };
  const groupRows = Object.entries(data.scopes).map(([code, label]) => {
    const row = node('tr');
    row.append(node('td', label), cell(productRows.filter(response => response.scopes.includes(code))));
    return row;
  });
  const groupTable = figureTable(groupRows, ['Product group', 'Products']);
  const groupHead = node('div', undefined, 'finding-title'); groupHead.append(node('h3', 'Product groups'), exportButton(() => groupTable, 'Sample composition product groups', false));
  section.append(groupHead, groupTable);
  section.append(node('p', 'A product can belong to more than one group.', 'muted'));
  const records = clinicalRecords(productRows);
  const coverTable = (title, labels, field) => {
    const rowsFor = labels.map(label => {
      const products = [...new Set(records.filter(record => record[field].includes(label)).map(record => record.response))];
      const row = node('tr', undefined, products.length ? '' : 'composition-gap');
      row.append(node('td', label), cell(products.filter(response => response.scopes.includes('A'))), cell(products.filter(response => !response.scopes.includes('A'))));
      return row;
    });
    const table = figureTable(rowsFor, [title, 'Hospital-wide CIS', 'Other products']);
    const head = node('div', undefined, 'finding-title'); head.append(node('h3', title), exportButton(() => table, `Sample composition ${title}`, false));
    section.append(head, table);
  };
  coverTable('Functional area', data.questions.find(q => q.id === 'clinicalCapabilities')?.options || [], 'functions');
  coverTable('Specialty', (data.clinical_specialties || []).filter(label => label !== 'Across specialties' && !label.startsWith('Other')), 'specialties');
  section.append(node('p', 'Hover a number to see the products. Rows with 0 are not covered by the responses. Free-text areas are listed in Product comparison.', 'muted'));
  return section;
}
function participationSection(groups) {
  const section = node('section', undefined, 'presentation-section');
  section.append(node('h2', 'Vendor participation'));
  const invitations = data.invitations || [];
  const invited = invitations.filter(item => item.invitation_sent);
  const hasRoster = invited.length > 0;
  const participated = [];
  const declined = [];
  const noResponse = [];
  for (const invitation of invited) {
    if (matchedVendorGroups(invitation, groups).length) participated.push(invitation.provider);
    else (invitation.declined ? declined : noResponse).push(invitation.provider);
  }
  const unlisted = groups.filter(group => !invitations.some(item => matchedVendorGroups(item, [group]).length)).map(group => group.name);
  const rows = [
    ['Participated', hasRoster ? participated.length + ' / ' + invited.length : groups.length + ' / —', hasRoster ? participated : groups.map(group => group.name)],
    ['Declined participation', hasRoster ? String(declined.length) : '—', declined],
    ['No response received', hasRoster ? String(noResponse.length) : '—', noResponse],
  ];
  const tableRows = rows.map(([label, value, names]) => {
    const row = node('tr');
    row.append(node('td', label), node('td', value, 'figure-value'));
    const details = node('td', undefined, 'figure-coverage');
    details.append(node('span', names.length ? names.join(', ') : hasRoster ? 'None' : 'Invitation list not entered'));
    row.append(details);
    return row;
  });
  section.append(figureTable(tableRows, ['Measure', 'Figure', 'Vendors']));
  const note = node('p', undefined, 'muted');
  const link = node('a', 'Manage vendor outreach');
  link.href = '#outreach';
  link.addEventListener('click', event => { event.preventDefault(); setActiveTab('outreach'); });
  note.append(link);
  section.append(note);
  if (!hasRoster) section.append(node('p', 'Tick Invitation sent in the vendor outreach tracker to establish the invited total.', 'muted'));
  if (unlisted.length) section.append(node('p', unlisted.length + ' responding vendor(s) need to be linked in the tracker: ' + unlisted.join(', ') + '.', 'muted'));
  const withoutSentFlag = invitations.filter(item => !item.invitation_sent && matchedVendorGroups(item, groups).length).map(item => item.provider);
  if (withoutSentFlag.length) section.append(node('p', 'These vendors answered but are not marked as invited: ' + withoutSentFlag.join(', ') + '. Check their invitation status in the tracker.', 'muted'));
  return section;
}
function renderPresentation(rows) {
  presentation.replaceChildren(...renderFindings(rows));
  // The earlier slide-by-slide figure tables stay available for checking numbers.
  const groups = productGroups(rows);
  const previous = node('details', undefined, 'presentation-section previous-figures');
  previous.append(node('summary', 'Detailed figure tables (earlier slide layout)'));
  for (const definition of presentationSections) {
    const section = node('section', undefined, 'presentation-section');
    section.append(node('h2', 'Slide ' + definition.slide + ' · ' + definition.title));
    if (definition.note) section.append(node('p', definition.note, 'muted'));
    section.append(figureTable(definition.keys.map(key => figureRow(key, groups))));
    previous.append(section);
  }
  presentation.append(previous);
}
function renderSubmissions() {
  submissions.replaceChildren();
  const card = node('article', undefined, 'card');
  card.append(node('h2', 'Saved submissions'));
  const rows = [...data.submissions].sort((a, b) => b.id - a.id);
  if (!rows.length) {
    card.append(node('p', 'No submissions are saved.', 'empty'));
    submissions.append(card); return;
  }
  const controls = node('div', undefined, 'submission-controls');
  const selectAll = node('input'); selectAll.type = 'checkbox'; selectAll.setAttribute('aria-label', 'Select all submissions');
  const selectAllLabel = node('label', undefined, 'select-all'); selectAllLabel.append(selectAll, node('span', 'Select all'));
  const deleteButton = node('button', undefined, 'danger-button'); deleteButton.type = 'button';
  const updateControls = () => {
    const count = rows.filter(row => selectedSubmissionIds.has(row.id)).length;
    deleteButton.textContent = `Delete ${count} selected`;
    deleteButton.disabled = !count;
    selectAll.checked = count === rows.length;
    selectAll.indeterminate = count > 0 && count < rows.length;
  };
  selectAll.addEventListener('change', () => {
    for (const row of rows) selectAll.checked ? selectedSubmissionIds.add(row.id) : selectedSubmissionIds.delete(row.id);
    for (const checkbox of card.querySelectorAll('tbody input[type=checkbox]')) checkbox.checked = selectedSubmissionIds.has(Number(checkbox.value));
    updateControls();
  });
  deleteButton.addEventListener('click', () => {
    const chosen = rows.filter(row => selectedSubmissionIds.has(row.id));
    if (!chosen.length) return;
    document.getElementById('delete-summary').textContent = chosen.map(row => `${row.provider || 'Unnamed provider'} (#${row.id}, version ${row.version})`).join(', ');
    document.getElementById('delete-error').textContent = '';
    document.getElementById('delete-confirmation').showModal();
  });
  controls.append(selectAllLabel, deleteButton); card.append(controls);
  const scroll = node('div', undefined, 'matrix-scroll');
  const table = node('table', undefined, 'submission-table');
  const head = node('thead'); const header = node('tr');
  for (const label of ['Select', 'Provider', 'Solution', 'Scope', 'Form version', 'Submitted', 'Respondent']) header.append(node('th', label));
  head.append(header); table.append(head);
  const body = node('tbody');
  for (const response of rows) {
    const row = node('tr');
    const checkbox = node('input'); checkbox.type = 'checkbox'; checkbox.value = response.id; checkbox.checked = selectedSubmissionIds.has(response.id);
    checkbox.setAttribute('aria-label', `Select ${response.provider || 'unnamed provider'} response #${response.id}`);
    checkbox.addEventListener('change', () => { if (checkbox.checked) selectedSubmissionIds.add(response.id); else selectedSubmissionIds.delete(response.id); updateControls(); });
    const selectCell = node('td'); selectCell.append(checkbox);
    const providerCell = node('td', `${response.provider || 'Unnamed provider'} · #${response.id}`);
    if (response.imported_pdf) {
      const link = node('a', 'Original PDF'); link.href = `/admin/analysis/submissions/${response.id}/pdf/`;
      const line = node('small'); line.append(link); providerCell.append(line);
    }
    row.append(selectCell, providerCell, node('td', response.solution || '—'), node('td', response.scopes.join(', ') || '—'), node('td', String(response.version)), node('td', new Date(response.submitted).toLocaleString()), node('td', response.email));
    body.append(row);
  }
  table.append(body); scroll.append(table); card.append(scroll); submissions.append(card); updateControls();
}
// ---------------------------------------------------------------------------
// Shared answer distribution helpers (Question overview, Findings).
// Read-only: these functions only derive counts from data already on the page.
// ---------------------------------------------------------------------------
const productLabel = response => `${response.solution || 'Unnamed product'} (${response.provider || 'Unnamed provider'})`;
const percent = (count, total) => total ? Math.round(count / total * 100) : 0;
function answerLabels(q, response) {
  const labels = [];
  const add = label => { if (label && !labels.includes(label)) labels.push(label); };
  if (q.kind === 'offerings') {
    for (const record of clinicalRecords([response])) {
      record.functions.forEach(add);
      record.specialties.filter(label => label !== 'Across specialties').forEach(add);
      labels.splice(0, labels.length, ...labels.filter(label => !/^not (answered|specified)$/i.test(label)));
    }
    return labels;
  }
  if (q.kind === 'capabilities' || q.kind === 'costs') {
    for (const label of (q.options || []).filter(option => option !== otherOption(q))) {
      const line = (response.answers[q.id] || '').split('\n').find(value => value.startsWith(label + ': '));
      if (line) add(`${label} → ${line.slice(label.length + 2).split(';')[0].trim()}`);
    }
    return labels;
  }
  const other = otherOption(q);
  const grouped = groupingMap(q.id);
  let otherChosen = false;
  const selected = answerSelection(response, q.id);
  if (selected.length) {
    for (const index of selected) {
      const label = q.options?.[Number(index)];
      if (label === other) otherChosen = true; else add(label);
    }
  } else {
    const byLength = [...(q.options || [])].sort((a, b) => b.length - a.length);
    for (const line of (response.answers[q.id] || '').split('\n')) {
      const label = byLength.find(option => line === option || line.startsWith(option + ': '));
      if (label === other) otherChosen = true; else add(label);
      if (q.kind === 'single' && label) break;
    }
  }
  const items = otherItems(q, response);
  for (const item of items) {
    const group = grouped.get(normalizeOther(item));
    if (group === NOTE_GROUP) continue;
    add(group && (q.options || []).includes(group) ? group : group ? `Other: ${group}` : 'Other');
  }
  if (otherChosen && !items.length) add('Other');
  // An answer whose only Other text was moved to notes is shown in Notes, not in charts.
  if (!labels.length && items.some(item => grouped.get(normalizeOther(item)) === NOTE_GROUP)) return labels;
  if (!labels.length && items.length) add('Other');
  if (!labels.length && (response.answers[q.id] || '').trim() && q.kind !== 'text') add('Other / earlier wording');
  return labels;
}
function distribution(q, rows) {
  const coverage = coverageFor(q, rows);
  const asked = [...coverage.answered, ...coverage.unanswered, ...coverage.notRecorded];
  const notAsked = rows.filter(response => !asked.includes(response));
  const bars = new Map();
  const ordered = q.kind === 'offerings'
    ? [...(q.options || []), ...(data.clinical_specialties || [])].filter(label => !/^Other\b/i.test(label))
    : q.kind === 'capabilities' || q.kind === 'costs' || q.kind === 'text' ? [] : (q.options || []).filter(label => label !== otherOption(q));
  ordered.forEach(label => bars.set(label, []));
  const otherTexts = new Map();
  if (q.kind !== 'text') {
    for (const response of coverage.answered) {
      if (!['offerings', 'capabilities', 'costs'].includes(q.kind)) {
        const items = otherItems(q, response);
        if (items.length) otherTexts.set(response.id, items);
      }
      for (const label of answerLabels(q, response)) {
        if (!bars.has(label)) bars.set(label, []);
        bars.get(label).push(response);
      }
    }
  }
  let entries = [...bars.entries()].map(([label, voters]) => ({ label, rows: voters }));
  if (q.kind === 'offerings' || q.kind === 'capabilities' || q.kind === 'costs') entries = entries.filter(entry => entry.rows.length || ordered.includes(entry.label));
  if (q.kind === 'offerings') entries.sort((a, b) => b.rows.length - a.rows.length);
  return {
    asked, answered: coverage.answered, noAnswer: [...coverage.unanswered, ...coverage.notRecorded],
    notAsked, bars: entries, otherTexts,
  };
}
function productNames(rows, otherTexts) {
  if (!rows.length) return 'None';
  return sortedVendors(rows).map(response => {
    const items = otherTexts?.get(response.id);
    return items?.length ? `${productLabel(response)}: “${items.join('”, “')}”` : productLabel(response);
  }).join('\n');
}
function addDistributionBars(parent, result, { showNoAnswer = true, highlight = [] } = {}) {
  const total = result.asked.length;
  const list = node('div', undefined, 'finding-bars');
  for (const entry of result.bars) {
    const row = node('div', undefined, 'bar-row' + (highlight.includes(entry.label) ? ' highlighted' : '') + (entry.rows.length ? '' : ' zero'));
    const button = node('button', undefined, 'bar'); button.type = 'button';
    const heading = node('span', undefined, 'bar-heading');
    heading.append(node('span', entry.label, 'bar-label'), node('span', `${entry.rows.length} of ${total}`, 'bar-count'));
    const track = node('span', undefined, 'bar-track'); const fill = node('span', undefined, 'bar-fill');
    fill.style.width = `${total ? entry.rows.length / total * 100 : 0}%`; track.append(fill);
    button.append(heading, track);
    button.setAttribute('aria-label', `${entry.label}: ${entry.rows.length} of ${total} products. ${productNames(entry.rows).replace(/\n/g, ', ')}`);
    button.addEventListener('click', () => row.classList.toggle('open'));
    row.append(button, node('div', productNames(entry.rows, entry.label.startsWith('Other') ? result.otherTexts : null), 'voters'));
    list.append(row);
  }
  if (showNoAnswer && result.noAnswer.length) {
    const row = node('div', undefined, 'bar-row no-answer');
    const button = node('button', undefined, 'bar'); button.type = 'button';
    const heading = node('span', undefined, 'bar-heading');
    heading.append(node('span', 'No answer given', 'bar-label'), node('span', `${result.noAnswer.length} of ${total}`, 'bar-count'));
    const track = node('span', undefined, 'bar-track'); const fill = node('span', undefined, 'bar-fill');
    fill.style.width = `${total ? result.noAnswer.length / total * 100 : 0}%`; track.append(fill);
    button.append(heading, track);
    button.addEventListener('click', () => row.classList.toggle('open'));
    row.append(button, node('div', productNames(result.noAnswer), 'voters'));
    list.append(row);
  }
  parent.append(list);
}
function coverageNote(q, result) {
  const parts = [`${result.asked.length} products asked`, `${result.answered.length} answered`];
  if (result.noAnswer.length) parts.push(`${result.noAnswer.length} no answer`);
  if (result.notAsked.length) parts.push(`${result.notAsked.length} not asked${scopedQuestions[q.id] ? ` (only shown to category ${scopedQuestions[q.id].join('/')})` : ''}`);
  return parts.join(' · ');
}
function questionButton(questionId, text) {
  const question = questionById.get(questionId);
  const button = node('button', text || (question ? `Q${question.number}` : questionId), 'link-button');
  button.type = 'button';
  if (question) button.setAttribute('aria-label', `Open question ${question.number} in All questions: ${question.label}`);
  button.addEventListener('click', () => showQuestion(questionId));
  return button;
}

// ---------------------------------------------------------------------------
// Question tables: one overview row per question, linked to the full tables.
// ---------------------------------------------------------------------------
function renderQuestionOverview(rows) {
  const card = node('article', undefined, 'card question-overview');
  const controls = node('div', undefined, 'overview-controls');
  const expand = node('button', 'Open all'); expand.type = 'button';
  const collapse = node('button', 'Close all'); collapse.type = 'button';
  expand.addEventListener('click', () => card.querySelectorAll('details.overview-row').forEach(item => { item.open = true; }));
  collapse.addEventListener('click', () => card.querySelectorAll('details.overview-row').forEach(item => { item.open = false; }));
  controls.append(expand, collapse); card.append(controls);
  let currentSection = '';
  for (const q of data.questions) {
    if (q.legacy) continue;
    const section = q.title.match(/^\d+\.\d+/)?.[0] || 'Other';
    if (section !== currentSection) {
      card.append(node('h3', `${section} ${sectionNames[section] || ''}`, 'overview-section'));
      currentSection = section;
    }
    const result = distribution(q, rows);
    const item = node('details', undefined, 'overview-row');
    item.open = openOverviewRows.has(q.id);
    item.addEventListener('toggle', () => { if (item.open) openOverviewRows.add(q.id); else openOverviewRows.delete(q.id); });
    const summary = node('summary');
    const head = node('span', undefined, 'overview-head');
    head.append(node('strong', `Q${q.number}`), node('span', q.label, 'overview-question'));
    const top = node('span', undefined, 'overview-top');
    if (q.kind === 'text') top.append(node('span', `${result.answered.length} written ${result.answered.length === 1 ? 'answer' : 'answers'}`, 'chip'));
    else {
      const ranked = [...result.bars].filter(entry => entry.rows.length).sort((a, b) => b.rows.length - a.rows.length).slice(0, 3);
      for (const entry of ranked) top.append(node('span', `${entry.label.length > 48 ? entry.label.slice(0, 46) + '…' : entry.label} · ${entry.rows.length}`, 'chip'));
      if (!ranked.length) top.append(node('span', 'No answers yet', 'chip muted-chip'));
    }
    summary.append(head, node('span', `${result.answered.length} / ${result.asked.length} answered`, 'overview-count'), top);
    item.append(summary);
    const body = node('div', undefined, 'overview-body');
    body.append(node('p', coverageNote(q, result), 'coverage'));
    if (q.kind === 'text') {
      const list = node('dl', undefined, 'open-answers');
      for (const response of sortedVendors(result.answered)) list.append(node('dt', productLabel(response)), node('dd', response.answers[q.id]));
      if (result.answered.length) body.append(list);
    } else if (scaleQuestions[q.id] && !scaleQuestions[q.id].findingsOnly) {
      scaleChart(body, q, rows);
    } else if (q.kind === 'single') {
      // Single choice adds up to 100%, so a pie fits. Multi-select answers overlap and stay as bars.
      const slices = new Map(result.bars.filter(entry => entry.rows.length).map(entry => [entry.label, entry.rows]));
      addPie(body, slices);
      if (result.noAnswer.length) body.append(node('p', `No answer given: ${productNames(result.noAnswer).replace(/\n/g, ', ')}`, 'finding-note'));
    } else addDistributionBars(body, result);
    const groupedNote = groupedOtherNote(q, result.answered);
    if (groupedNote) body.append(groupedNote);
    if (q.kind !== 'offerings' && otherOption(q) && result.otherTexts.size) addOtherAnswers(body, q, result.answered, result.asked.length);
    body.append(questionButton(q.id, 'Open full table for this question'));
    item.append(body);
    card.append(item);
  }
  return card;
}

// ---------------------------------------------------------------------------
// Product comparison: which vendors cover a module or specialty?
// ---------------------------------------------------------------------------
let moduleQuery = '';
function moduleRecordText(record) {
  return [record.name, record.developer, record.description, ...record.functions, ...record.specialties, ...(record.purposes || [])].join(' ').toLowerCase();
}
function renderModuleFinder(records, productName) {
  const card = node('article', undefined, 'card module-finder');
  const functionOrder = (data.questions.find(q => q.id === 'clinicalCapabilities')?.options || []).filter(label => !/^Other\b/i.test(label));
  const specialtyOrder = (data.clinical_specialties || []).filter(label => !/^Other\b/i.test(label));
  const modules = new Map();
  const addedSpecialties = new Set();
  for (const record of records) record.specialties.forEach(label => { if (!specialtyOrder.includes(label)) addedSpecialties.add(label); });
  for (const record of records)
    for (const label of [...record.functions, ...record.specialties]) {
      if (label === 'Across specialties' || /^not (answered|specified)$/i.test(label)) continue;
      if (!modules.has(label)) modules.set(label, []);
      modules.get(label).push(record);
    }
  const rank = label => functionOrder.includes(label) ? functionOrder.indexOf(label) : specialtyOrder.includes(label) ? 100 + specialtyOrder.indexOf(label) : addedSpecialties.has(label) ? 2000 : 1000;
  const moduleNames = [...new Set([...functionOrder, ...specialtyOrder, ...modules.keys()])]
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const groupOf = label => functionOrder.includes(label) ? 'Functional areas' : specialtyOrder.includes(label) ? 'Specialties' : addedSpecialties.has(label) ? 'Additional specialties reported by vendors' : 'Additional functional areas reported by vendors';
  const moduleGroups = () => ['Functional areas', 'Specialties', 'Additional functional areas reported by vendors', 'Additional specialties reported by vendors']
    .map(group => [group, moduleNames.filter(label => groupOf(label) === group)]);
  const vendorsFor = list => [...new Set(list.map(record => record.response.provider))].sort((a, b) => a.localeCompare(b));

  const input = { value: moduleQuery };
  const chips = node('div', undefined, 'module-chips');
  for (const [group, names] of moduleGroups()) {
    if (!names.length) continue;
    const block = node('div', undefined, 'module-chip-group');
    block.append(node('span', group, 'module-chip-title'));
    for (const label of names) {
      const count = vendorsFor(modules.get(label) || []).length;
      const chip = node('button', `${label} · ${count}`, 'module-chip' + (count ? '' : ' zero'));
      chip.type = 'button'; chip.dataset.module = label;
      chip.setAttribute('aria-pressed', String(normalizeOther(moduleQuery) === normalizeOther(label)));
      chip.addEventListener('click', () => { moduleQuery = normalizeOther(moduleQuery) === normalizeOther(label) ? '' : label; input.value = moduleQuery; update(); });
      block.append(chip);
    }
    chips.append(block);
  }
  card.append(chips);
  const results = node('div', undefined, 'module-results');
  card.append(results);
  function update() {
    for (const chip of chips.querySelectorAll ? chips.querySelectorAll('.module-chip') : [])
      chip.setAttribute('aria-pressed', String(normalizeOther(moduleQuery) === normalizeOther(chip.dataset.module)));
    results.replaceChildren();
    const query = normalizeOther(moduleQuery);
    if (!query) {
      results.append(node('p', `${records.length} offerings · ${vendorsFor(records).length} vendors`, 'coverage'));
      return;
    }
    const exact = moduleNames.find(label => normalizeOther(label) === query);
    const matches = records.filter(record => exact
      ? [...record.functions, ...record.specialties].some(label => normalizeOther(label) === query)
      : moduleRecordText(record).includes(query));
    const vendors = vendorsFor(matches);
    results.append(node('p', matches.length
      ? `${vendors.length} ${vendors.length === 1 ? 'vendor' : 'vendors'} with ${matches.length} ${matches.length === 1 ? 'offering' : 'offerings'} for “${moduleQuery.trim()}”: ${vendors.join(', ')}`
      : `No reported offering matches “${moduleQuery.trim()}”.`, 'module-answer'));
    if (!matches.length) return;
    const scroll = node('div', undefined, 'matrix-scroll');
    const table = node('table', undefined, 'answer-matrix module-table');
    const head = node('thead'); const header = node('tr');
    for (const title of ['Vendor', 'Product / module', 'Type', 'Why it matches', 'What it does', 'CIS relationship']) header.append(node('th', title));
    head.append(header); table.append(head);
    const body = node('tbody');
    for (const record of matches.sort((a, b) => a.response.provider.localeCompare(b.response.provider) || productName(a).localeCompare(productName(b)))) {
      const row = node('tr');
      const vendor = node('th'); vendor.append(node('strong', record.response.provider)); vendor.append(node('small', `${record.response.solution || 'Unnamed product'} · #${record.response.id}`));
      const reason = exact ? exact : [...record.functions, ...record.specialties].filter(label => normalizeOther(label).includes(query)).join(', ') || (normalizeOther(record.name).includes(query) ? 'Product name' : 'Description');
      row.append(vendor,
        node('td', productName(record) + (record.source === 'partner' ? `\nThird-party product by ${record.developer}` : '')),
        node('td', record.kind === 'core' ? 'Core CIS' : record.kind === 'integration' ? 'Third-party integration' : 'Specialized function'),
        node('td', reason),
        node('td', record.description || '—'),
        node('td', record.categoryB ? (record.cisRelationship === 'other' ? `Other: ${record.cisRelationshipOther || 'not specified'}` : (record.response.version < 14 ? previousCisRelationshipLabels : cisRelationshipLabels)[record.cisRelationship] || 'Not answered') : '—'));
      body.append(row);
    }
    table.append(body); scroll.append(table); results.append(scroll);
  }
  update();

  // Module × vendor grid
  const vendors = vendorsFor(records);
  const grid = node('details', undefined, 'module-grid');
  grid.open = true;
  grid.append(node('summary', `Module coverage by vendor · ${moduleNames.filter(label => modules.has(label)).length} modules × ${vendors.length} vendors`));
  const scroll = node('div', undefined, 'matrix-scroll');
  const table = node('table', undefined, 'answer-matrix module-grid-table');
  const head = node('thead'); const header = node('tr');
  header.append(node('th', 'Module'), node('th', 'Vendors'));
  for (const vendor of vendors) header.append(node('th', vendor, 'vendor-column'));
  head.append(header); table.append(head);
  const body = node('tbody');
  let previousGroup = '';
  for (const label of moduleNames) {
    const group = groupOf(label);
    if (group !== previousGroup) {
      const divider = node('tr', undefined, 'vendor-group'); const cell = node('th', group); cell.colSpan = vendors.length + 2; divider.append(cell); body.append(divider);
      previousGroup = group;
    }
    const list = modules.get(label) || [];
    const row = node('tr');
    const name = node('th'); const button = node('button', label, 'link-button'); button.type = 'button';
    button.addEventListener('click', () => { moduleQuery = label; input.value = label; update(); card.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); });
    name.append(button);
    row.append(name, node('td', String(vendorsFor(list).length), 'module-count'));
    for (const vendor of vendors) {
      const products = [...new Set(list.filter(record => record.response.provider === vendor).map(productName))];
      const cell = node('td', products.length ? '✓' : '', products.length ? 'matrix-yes' : 'matrix-no');
      if (products.length) cell.title = products.join('\n');
      cell.setAttribute('aria-label', `${label} — ${vendor}: ${products.length ? products.join(', ') : 'not reported'}`);
      row.append(cell);
    }
    body.append(row);
  }
  table.append(body); scroll.append(table); grid.append(scroll); card.append(grid);
  return card;
}

// ---------------------------------------------------------------------------
// Findings: the presentation figures, grouped by the analysis dimensions.
// ---------------------------------------------------------------------------
// Each subgroup answers one question a hospital would ask a vendor.
const CLOUD_OPTIONS = ['Private cloud', 'Public cloud', 'Hybrid deployment'];
// Findings only: where a product can run, as nested shares (cloud is a subset of outside the hospital).
function hostingPie(parent, q, result) {
  const groups = new Map([['Cloud option (private, public or hybrid)', []], ['Outside the hospital, vendor-run, no cloud', []], ['Only in the hospital (on-premise)', []]]);
  const [cloud, vendor, inside] = [...groups.values()];
  for (const response of sortedVendors(result.answered)) {
    const labels = answerLabels(q, response);
    if (!labels.length) continue;
    if (labels.some(label => CLOUD_OPTIONS.includes(label))) cloud.push(response);
    else if (labels.some(label => label !== 'Customer on-premise')) vendor.push(response);
    else inside.push(response);
  }
  addPie(parent, groups, ['#007d76', '#7cc3bb', '#a3aaa8']);
}
// Findings only: one stacked bar per cost item, running costs first, project costs second.
const COST_GROUPS = [
  ['Running costs', ['Software updates', 'Major version upgrades', 'Standard support', 'Training / implementation training', 'Hosting / infrastructure']],
  ['Project costs', ['Initial implementation', 'Data migration', 'Interfaces / integrations', 'Vendor-provided configuration / customization', 'Custom development']],
];
const COST_STATUS = [
  ['Included', 'Included', '#007d76', '#fff'],
  ['One-time additional', 'Extra, one-time', '#dc8b28', '#17302d'],
  ['Recurring additional', 'Extra, recurring', '#a8561a', '#fff'],
  ['Depends on scope/contract', 'Depends on contract', '#f1d9b0', '#17302d'],
  ['', 'Not applicable / no answer', '#e6ebea', '#17302d'],
];
function costsStack(parent, q, result) {
  const responses = sortedVendors(result.answered);
  if (!responses.length) return;
  const wrap = node('div', undefined, 'scale cost-stack');
  const legend = node('div', undefined, 'cost-legend');
  for (const [, label, color] of COST_STATUS) {
    const key = node('span', undefined, 'cost-key'); const swatch = node('i'); swatch.style.background = color;
    key.append(swatch, node('span', label)); legend.append(key);
  }
  wrap.append(legend);
  const tip = node('div', '', 'scale-tip'); tip.hidden = true;
  for (const [groupTitle, items] of COST_GROUPS) {
    wrap.append(node('div', groupTitle, 'cost-group'));
    for (const item of items) {
      const buckets = COST_STATUS.map(() => []);
      for (const response of responses) {
        const found = answerLabels(q, response).find(label => label.startsWith(item + ' → '));
        const status = found ? found.slice(item.length + 3) : '';
        const index = COST_STATUS.findIndex(([value]) => value && value === status);
        buckets[index >= 0 ? index : COST_STATUS.length - 1].push(response);
      }
      const row = node('div', undefined, 'cost-row');
      row.append(node('span', item.replace('Vendor-provided configuration / customization', 'Configuration / customisation').replace('Training / implementation training', 'Training'), 'cost-label'));
      const bar = node('div', undefined, 'scale-bar cost-bar');
      buckets.forEach((members, index) => {
        if (!members.length) return;
        const [, label, color, text] = COST_STATUS[index];
        const seg = node('button', String(members.length), 'scale-seg'); seg.type = 'button';
        seg.style.flex = `${members.length} 1 0`; seg.style.background = color; seg.style.color = text;
        const names = members.map(productLabel).join('\n');
        seg.setAttribute('aria-label', `${item}, ${label}: ${members.length}. ${names.replace(/\n/g, ', ')}`);
        const show = () => {
          tip.textContent = `${item} · ${label} · ${members.length}\n${names}`;
          tip.hidden = false;
          tip.style.top = `${row.offsetTop + row.offsetHeight + 4}px`;
          tip.style.left = `${Math.max(0, Math.min(seg.offsetLeft, wrap.clientWidth - tip.offsetWidth))}px`;
        };
        const hide = () => { tip.hidden = true; };
        seg.addEventListener('mouseenter', show); seg.addEventListener('focus', show);
        seg.addEventListener('mouseleave', hide); seg.addEventListener('blur', hide);
        bar.append(seg);
      });
      row.append(bar); wrap.append(row);
    }
  }
  wrap.append(tip);
  parent.append(wrap);
}
const F = {
  deployment: { question: 'deployment', title: 'Deployment models offered', measure: 'cloud', hostingPie: true, caption: 'can be run outside the hospital (cloud or vendor-run)', also: [{ options: CLOUD_OPTIONS, caption: 'offer a cloud option (private, public or hybrid)' }, { only: ['Customer on-premise'], caption: 'run only in the hospital (customer on-premise)' }] },
  switzerland: { question: 'switzerland', title: 'All patient data can stay in Switzerland', measure: 'swissResidency', caption: 'can keep all patient data, including backups, in Switzerland', also: [{ options: ['Yes, but subject to specific deployment/hosting model'], caption: 'of these only under a specific hosting model' }] },
  apiAccess: { question: 'apiAccess', title: 'Access through documented, standardized APIs', options: ['Most or all relevant data and functionality are accessible through documented, standardized interfaces/APIs'], caption: 'say most or all data and functions are reachable through documented standard APIs' },
  apiTypes: { question: 'apiTypes', title: 'Documented API types', measure: 'documentedApis', caption: 'provide documented APIs', also: [{ options: ['Proprietary REST APIs'], caption: 'offer proprietary REST APIs' }, { options: ['Standards-based REST APIs (e.g. HL7 FHIR)'], caption: 'offer standards-based REST APIs' }] },
  standards: { question: 'standards', title: 'Interoperability standards in production', measure: 'fhirStandard', caption: 'support HL7 FHIR in production', also: [{ options: ['HL7 v2'], caption: 'support HL7 v2' }] },
  testing: { question: 'interoperabilityTesting', title: 'Swiss interoperability testing', measure: 'testing', caption: 'took part in Swiss-relevant interoperability testing (e.g. Projectathon)' },
  thirdParty: { question: 'thirdPartyIntegration', title: 'Third-party apps in the CIS (CIS vendors)', measure: 'apiWriteBack', caption: 'allow write-back through documented APIs' },
  independence: { question: 'developerIndependence', title: 'Independent third-party development (CIS vendors)', measure: 'independentDevelopment', caption: 'let third parties build integrations without the vendor (some after registration)' },
  resources: { question: 'developerResources', title: 'Developer resources (CIS vendors)', measure: 'sandbox', caption: 'offer a sandbox / test environment' },
  appStandards: { question: 'appIntegrationStandards', title: 'App integration standards', measure: 'smart', caption: 'support SMART on FHIR' },
  retention: { question: 'dataRetention', title: 'Patient data stored persistently', options: ['Yes'], caption: 'store patient/clinical data persistently' },
  structuredTypes: { question: 'structuredTypes', title: 'Structured clinical information' },
  terminologies: { question: 'terminologies', title: 'Clinical terminologies', measure: 'snomed', caption: 'support SNOMED CT', also: [{ options: ['LOINC'], caption: 'support LOINC' }] },
  models: { question: 'clinicalModels', title: 'Clinical data models', options: ['Proprietary data model'], caption: 'use a proprietary data model', also: [{ options: ['HL7 FHIR resources/profiles'], caption: 'use FHIR resources/profiles' }, { options: ['openEHR archetypes/templates'], caption: 'use openEHR' }] },
  reporting: { question: 'reportingMethods', title: 'Reporting and analysis access' },
  research: { question: 'research', title: 'Research use', measure: 'researchApi', caption: 'offer research APIs / data extraction' },
  secondary: { question: 'secondary', title: 'Secondary-use governance', measure: 'secondaryGovernance', caption: 'offer at least one secondary-use governance function' },
  dataCapabilities: { question: 'dataCapabilities', title: 'Data / interoperability building blocks (category C)' },
  export: { question: 'export', title: 'Complete record export', measure: 'recordExport', caption: 'can export the complete record in standardized, vendor-neutral formats' },
  transition: { question: 'transition', title: 'Exit and transition provisions', measure: 'exitProcess', caption: 'have a contractually defined exit / transition process', also: [{ options: ['No formal exit provisions'], caption: 'have no formal exit provisions' }] },
  rights: { question: 'rights', title: 'Rights to customer-built configuration and content', measure: 'reusableContent', caption: 'let the customer keep and reuse its configurations and content independently' },
  exitCosts: { question: 'exitCosts', title: 'Termination and switching costs', options: ['No specific termination/exit fees'], caption: 'report no specific exit fees' },
  term: { question: 'term', title: 'Initial contract term', options: ['>3–5 years', '>5 years'], caption: 'start with a contract term of more than 3 years' },
  roadmap: { question: 'roadmap', title: 'Customer influence on the roadmap', options: ['Customers participate in formal prioritisation processes', 'Customers have formal decision/voting rights over selected roadmap priorities'], caption: 'give customers a formal role in roadmap prioritisation' },
  configuration: { question: 'configuration', title: 'Customer-specific configuration', options: ['Most standard configuration can be performed independently by trained customer administrators'], caption: 'let trained customer administrators do most configuration themselves' },
  implementation: { question: 'implementationInvolvement', title: 'Implementation involvement', options: ['Can be implemented independently by the customer using standard documentation/tools', 'Vendor/implementation-partner support is available but optional'], caption: 'can be implemented without mandatory vendor support' },
  security: { question: 'security', title: 'Security capabilities', options: ['Multi-factor authentication (MFA)'], caption: 'support multi-factor authentication' },
  certifications: { question: 'certifications', title: 'Certifications and conformity', measure: 'iso27001', caption: 'hold ISO/IEC 27001' },
  documentation: { question: 'documentationMethods', title: 'Documentation burden reduction', options: ['Ambient AI documentation'], caption: 'offer ambient AI documentation', also: [{ options: ['Speech-to-text'], caption: 'offer speech-to-text' }, { options: ['Automated extraction/structuring of clinical information'], caption: 'offer automated extraction / structuring' }] },
  aiMentions: { aiMentions: true, title: 'AI mentioned in free-text answers' },
  thirdPartyApproval: { question: 'thirdPartyApproval', title: 'Third-party app approval (CIS vendors)' },
  archive: { question: 'archive', title: 'Long-term document and image storage' },
  exportDetails: { question: 'exportDetails', title: 'Export limitations and dependencies' },
  dataExchangeHandling: { question: 'dataExchangeHandling', title: 'Exchanged data handling (category C)' },
  dataIndependent: { question: 'dataIndependent', title: 'Data solution independent of CIS (category C)' },
  clinicalCapabilities: { question: 'clinicalCapabilities', title: 'Clinical functional areas' },
  patientFunctions: { question: 'patientFunctions', title: 'Patient-facing functions' },
  languages: { question: 'languages', title: 'Patient-facing languages' },
  aggregationMethods: { question: 'aggregationMethods', title: 'Information from several systems' },
  writeBack: { question: 'writeBack', title: 'Patient data written back to clinical systems' },
  patientExchange: { question: 'patientExchange', title: 'Patient solution data exchange' },
  patientIndependent: { question: 'patientIndependent', title: 'Patient solution independent of CIS' },
  pricing: { question: 'pricing', title: 'Licence / subscription pricing' },
  costs: { question: 'costs', title: 'What is in the price?', costsStack: true },
  requirements: { question: 'requirements', title: 'Standard configuration without custom integration' },
  rollout: { question: 'rollout', title: 'Rollout approaches' },
  migration: { question: 'migration', title: 'Migration approach' },
  goLive: { question: 'goLive', title: 'Change management and go-live services' },
};
const findingDimensions = [
  { id: 'products', title: 'Principal products', link: 'products' },
  { id: 'hosting', title: 'Hosting', groups: [
    { title: 'Where does it run, and does data stay in Switzerland?', findings: [F.deployment, F.switzerland] },
  ] },
  { id: 'interfaces', title: 'Interfaces', groups: [
    { title: 'Can we connect at all?', findings: [F.apiAccess, F.apiTypes] },
    { title: 'Do we speak the same language?', findings: [F.standards, F.testing] },
    { title: 'Can others build on it?', findings: [F.thirdParty, F.independence, F.resources, F.thirdPartyApproval, F.appStandards] },
  ] },
  { id: 'data', title: 'Data', groups: [
    { title: 'Is the data structured and coded?', findings: [F.retention, F.structuredTypes, F.terminologies, F.models] },
    { title: 'Can we reuse it?', findings: [F.reporting, F.research, F.secondary] },
  ] },
  { id: 'patients', title: 'Patients', groups: [
    { title: 'What can patients do?', findings: [F.patientFunctions, F.languages] },
    { title: 'Does patient data flow back?', findings: [F.aggregationMethods, F.writeBack, F.patientExchange] },
  ] },
  { id: 'security', title: 'Security', groups: [
    { title: 'Which controls and certifications are in place?', findings: [F.security, F.certifications] },
  ] },
  { id: 'costs', title: 'Licensing and costs', groups: [
    { title: 'How is it priced, and for how long?', findings: [F.pricing, F.costs, F.term] },
  ] },
  { id: 'implementation', title: 'Implementation', groups: [
    { title: 'Who implements it?', findings: [F.implementation, F.requirements] },
    { title: 'How is it rolled out?', findings: [F.rollout, F.migration, F.goLive] },
  ] },
  { id: 'development', title: 'Maintenance and development', groups: [
    { title: 'Who decides?', findings: [F.roadmap, F.configuration] },
  ] },
  { id: 'exit', title: 'Exit', groups: [
    { title: 'Can we leave?', findings: [F.export, F.exportDetails, F.archive, F.transition, F.rights, F.exitCosts] },
  ] },
  { id: 'ai', title: 'Emerging technologies', groups: [
    { title: 'Where is AI already used?', findings: [F.documentation, F.aiMentions] },
  ] },
  { id: 'alternatives', title: 'Alternative solutions', groups: [
    { title: 'What do data platforms add?', findings: [F.dataCapabilities, F.dataExchangeHandling, F.dataIndependent] },
    { title: 'Can patient solutions run without a specific CIS?', findings: [F.patientIndependent] },
  ] },
];
// Business plan structure: market analysis points the questionnaire can answer.
const findingChapters = [
  { id: 'landscape', title: 'Solution landscape', dimensions: ['products', 'hosting', 'interfaces', 'data', 'patients', 'security'] },
  { id: 'business', title: 'Business models', dimensions: ['costs', 'implementation', 'development', 'exit'] },
  { id: 'dynamics', title: 'Market dynamics', dimensions: ['ai', 'alternatives'] },
];
// Shown in Product comparison instead of Findings.
const findingsElsewhere = new Set(['clinicalCapabilities', 'specialties']);
// Questions added to the questionnaire later still appear, in a last group.
function findingChaptersWithRest() {
  const byId = new Map(findingDimensions.map(dimension => [dimension.id, dimension]));
  const chapters = findingChapters.map(chapter => ({ ...chapter, dimensions: chapter.dimensions.map(id => byId.get(id)) }));
  const shown = new Set(findingDimensions.flatMap(dimension => (dimension.groups || []).flatMap(group => group.findings.map(spec => spec.question))));
  const rest = data.questions.filter(q => !q.legacy && !shown.has(q.id) && !findingsElsewhere.has(q.id)).map(q => ({ question: q.id, title: q.label }));
  if (rest.length) chapters.push({ id: 'other', title: 'Other questions', dimensions: [{ id: 'other', title: 'Not yet grouped', groups: [{ title: 'Not yet grouped', findings: rest }] }] });
  return chapters;
}

// Scale questions: answers ordered from closed / vendor-dependent (left) to open / customer-controlled (right).
const scaleQuestions = {
  // Findings only; All questions keeps the plain distribution.
  term: { findingsOnly: true, ends: ['Long commitment', 'Flexible'], levels: [
    ['>5 years', 'More than 5 years'], ['>3–5 years', '3–5 years'], ['>1–3 years', '1–3 years'], ['≤1 year', '1 year or less'],
  ] },
  apiAccess: { ends: ['Closed', 'Open'], levels: [
    ['No documented, standardized interfaces/APIs are available', 'No documented API'],
    ['Interfaces/APIs are available only for selected data domains or specific use cases', 'Selected data / use cases only'],
    ['A substantial range of data and functionality is accessible, but important areas are not covered', 'Broad, with important gaps'],
    ['Most or all relevant data and functionality are accessible through documented, standardized interfaces/APIs', 'Most or all data and functions'],
  ] },
  developerIndependence: { ends: ['Vendor only', 'Independent'], levels: [
    ['No', 'No'], ['Yes, after registration/approval by the vendor', 'After vendor approval'], ['Yes, independently', 'Independently'],
  ] },
  export: { ends: ['Locked in', 'Portable'], levels: [
    ['Partial export only', 'Partial only'],
    ['Export requires vendor-specific migration/conversion services', 'Needs vendor conversion'],
    ['Yes, complete export, but partly in proprietary formats', 'Complete, partly proprietary'],
    ['Yes, complete export in standardized/vendor-neutral formats', 'Complete, vendor-neutral'],
  ] },
  rights: { ends: ['Vendor', 'Customer'], levels: [
    ['Vendor retains primary rights/control', 'Vendor keeps rights'],
    ['Customer can use them within the solution but cannot freely reuse them elsewhere', 'Usable only inside'],
    ['Rights are shared between customer and vendor', 'Shared'],
    ['Customer retains rights and can export/reuse them independently of the solution', 'Customer owns and reuses'],
  ] },
  configuration: { ends: ['Vendor', 'Customer'], levels: [
    ['Customer-specific adaptations generally require software development', 'Needs software development'],
    ['Configuration generally requires vendor or implementation-partner support', 'Needs vendor / partner'],
    ['Some configuration can be performed by the customer', 'Customer does some'],
    ['Most standard configuration can be performed independently by trained customer administrators', 'Customer does most'],
  ] },
  implementationInvolvement: { ends: ['Vendor', 'Customer'], levels: [
    ['Certified implementation partner is required', 'Certified partner required'],
    ['Vendor-led implementation is required', 'Vendor-led'],
    ['Vendor or implementation-partner configuration/support is normally required', 'Vendor / partner normally needed'],
    ['Vendor/implementation-partner support is available but optional', 'Support optional'],
    ['Can be implemented independently by the customer using standard documentation/tools', 'Customer alone'],
  ] },
  writeBack: { ends: ['None', 'Automatic'], levels: [
    ['No', 'No'],
    ['Only as documents or unstructured data', 'Only as documents'],
    ['Partially or selected data types', 'Partially'],
    ['Yes, after review or approval', 'After review'],
    ['Yes, automatically', 'Automatically'],
  ] },
  roadmap: { ends: ['Listened to', 'Decides with'], highest: true, marker: ['Joint development / co-development with customers', 'also co-develop with customers'], levels: [
    ['No formal customer involvement', 'No formal involvement'],
    ['Customer feedback / feature requests', 'Feedback / requests'],
    ['Customer advisory board / user group', 'Advisory board'],
    ['Customers participate in formal prioritisation processes', 'Formal prioritisation'],
    ['Customers have formal decision/voting rights over selected roadmap priorities', 'Voting rights'],
  ] },
};
const scaleRamps = { 3: ['#cfe9e4', '#6fbcae', '#007d76'], 4: ['#d9efeb', '#9dd3c8', '#4fa99b', '#007d76'], 5: ['#e3f3f0', '#b4ddd5', '#7cc2b5', '#3f9d8f', '#006b65'] };
function scaleResult(q, rows) {
  const config = scaleQuestions[q.id];
  const levels = config.levels.map(([label, short]) => ({ label, short, rows: [] }));
  const other = [];
  const marked = new Set();
  for (const response of distribution(q, rows).answered) {
    const labels = answerLabels(q, response);
    if (!labels.length) continue;
    if (config.marker && labels.includes(config.marker[0])) marked.add(response.id);
    const indexes = labels.map(label => config.levels.findIndex(([value]) => value === label)).filter(index => index >= 0);
    const rest = labels.filter(label => !config.levels.some(([value]) => value === label) && !(config.marker && label === config.marker[0]));
    if (indexes.length && (config.highest || !rest.length)) levels[Math.max(...indexes)].rows.push(response);
    else other.push(response);
  }
  return { config, levels, other, marked, total: levels.reduce((sum, level) => sum + level.rows.length, 0) + other.length };
}
const scaleColors = count => scaleRamps[count] || scaleRamps[5];
function scaleChart(parent, q, rows, ownExport = true) {
  const result = scaleResult(q, rows);
  const { config, levels, other, marked, total } = result;
  if (!total) return;
  const colors = scaleColors(levels.length);
  const wrap = node('div', undefined, 'scale');
  const ends = node('div', undefined, 'scale-ends');
  ends.append(node('span', `← ${config.ends[0]}`), node('span', `${config.ends[1]} →`));
  const bar = node('div', undefined, 'scale-bar');
  const captions = node('div', undefined, 'scale-captions');
  const tip = node('div', '', 'scale-tip'); tip.hidden = true;
  const names = list => sortedVendors(list).map(response => productLabel(response) + (marked.has(response.id) ? ' ◆' : '')).join('\n');
  const segment = (members, label, color, dark, isOther) => {
    if (!members.length) return;
    const width = `${members.length / total * 100}%`;
    const seg = node('button', String(members.length), 'scale-seg' + (isOther ? ' other' : '')); seg.type = 'button';
    seg.style.flex = `${members.length} 1 0`;
    if (!isOther) { seg.style.background = color; seg.style.color = dark ? '#fff' : '#17302d'; }
    seg.setAttribute('aria-label', `${label}: ${members.length} of ${total}. ${names(members).replace(/\n/g, ', ')}`);
    const show = () => {
      tip.textContent = `${label} · ${members.length}\n${names(members)}`;
      tip.hidden = false;
      tip.style.left = `${Math.max(0, Math.min(seg.offsetLeft, wrap.clientWidth - tip.offsetWidth))}px`;
    };
    const hide = () => { tip.hidden = true; };
    seg.addEventListener('mouseenter', show); seg.addEventListener('focus', show);
    seg.addEventListener('mouseleave', hide); seg.addEventListener('blur', hide);
    bar.append(seg);
    const caption = node('span', label, 'scale-caption' + (isOther ? ' other' : ''));
    caption.style.flex = `${members.length} 1 0`;
    captions.append(caption);
  };
  levels.forEach((level, index) => segment(level.rows, level.short, colors[index], index >= levels.length - 2, false));
  segment(other, 'Other', '', false, true);
  wrap.append(ends, bar, captions, tip);
  if (config.marker && marked.size) wrap.append(node('p', `◆ ${marked.size} ${config.marker[1]}`, 'scale-marker'));
  const exportButton = node('button', 'Export graph', 'copy-button'); exportButton.type = 'button';
  exportButton.addEventListener('click', () => exportScale(q, result));
  if (ownExport) wrap.append(exportButton);
  parent.append(wrap);
}
// Paper export: counts and answer levels only, no product names.
function scaleSvg(q, result) {
  const { config, levels, other, marked, total } = result;
  const colors = scaleColors(levels.length);
  const width = 900, x0 = 20, barWidth = width - 40, top = 54, barHeight = 40, height = 190;
  const esc = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const wrapText = (text, maxChars) => {
    const lines = []; let line = '';
    for (const word of text.split(' ')) {
      if (line && (line + ' ' + word).length > maxChars) { lines.push(line); line = word; } else line = line ? line + ' ' + word : word;
    }
    if (line) lines.push(line);
    return lines;
  };
  const parts = [`<rect width="${width}" height="${height}" fill="#ffffff"/>`,
    `<text x="${x0}" y="40" font-size="12" font-weight="600" fill="#526965" letter-spacing="0.5">← ${esc(config.ends[0].toUpperCase())}</text>`,
    `<text x="${x0 + barWidth}" y="40" font-size="12" font-weight="600" fill="#526965" text-anchor="end" letter-spacing="0.5">${esc(config.ends[1].toUpperCase())} →</text>`];
  const segments = [...levels.map((level, index) => ({ count: level.rows.length, label: level.short, color: colors[index], dark: index >= levels.length - 2 })),
    { count: other.length, label: 'Other', color: '#e6ebea', dark: false }].filter(seg => seg.count);
  let x = x0;
  for (const seg of segments) {
    const w = seg.count / total * barWidth;
    parts.push(`<rect x="${(x + 1).toFixed(1)}" y="${top}" width="${Math.max(w - 2, 1).toFixed(1)}" height="${barHeight}" rx="4" fill="${seg.color}"/>`);
    parts.push(`<text x="${(x + w / 2).toFixed(1)}" y="${top + 26}" font-size="15" font-weight="700" text-anchor="middle" fill="${seg.dark ? '#ffffff' : '#17302d'}">${seg.count}</text>`);
    parts.push(`<line x1="${(x + 1).toFixed(1)}" x2="${(x + w - 5).toFixed(1)}" y1="${top + barHeight + 10}" y2="${top + barHeight + 10}" stroke="#17302d" stroke-width="2"/>`);
    wrapText(seg.label, Math.max(6, Math.floor((w - 6) / 6.6))).forEach((line, index) => {
      parts.push(`<text x="${(x + 1).toFixed(1)}" y="${top + barHeight + 26 + index * 14}" font-size="11.5" font-weight="600" fill="#17302d">${esc(line)}</text>`);
    });
    x += w;
  }
  const foot = [`n = ${total} products`];
  if (config.marker && marked.size) foot.push(`◆ ${marked.size} ${config.marker[1]}`);
  parts.push(`<text x="${x0}" y="${height - 12}" font-size="11" fill="#7a8f8b">${esc(foot.join(' · '))}</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Helvetica, Arial, sans-serif">${parts.join('')}</svg>`;
}
// Export a graph or table as an image with aggregated numbers only: product names, hover lists,
// written answers and buttons are stripped from a copy before it is drawn.
function exportAggregated(element, name, filtered = true) {
  const box = element.getBoundingClientRect();
  const copy = element.cloneNode(true);
  copy.querySelectorAll('.voters, .pie-tooltip, .scale-tip, .open-answers, details, button.copy-button, .export-icon, .finding-footer, .question-link, td.figure-coverage').forEach(item => item.remove());
  for (const item of [copy, ...copy.querySelectorAll('*')]) { item.removeAttribute('title'); item.removeAttribute('aria-label'); }
  copy.querySelectorAll('[style*="display: none"]').forEach(item => item.remove());
  copy.style.margin = '0'; copy.style.width = `${Math.ceil(box.width)}px`;
  const css = [...document.styleSheets].map(sheet => { try { return [...sheet.cssRules].map(rule => rule.cssText).join('\n'); } catch { return ''; } }).join('\n');
  const holder = document.createElement('div'); holder.style.cssText = 'position:absolute;left:-10000px;top:0;background:#fff;padding:16px'; holder.append(copy); document.body.append(holder);
  const width = Math.ceil(holder.offsetWidth), height = Math.ceil(holder.offsetHeight);
  holder.remove(); holder.style.cssText = 'background:#fff;padding:16px';
  const xml = new XMLSerializer().serializeToString(holder);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="font-family:system-ui,sans-serif;color:#173331"><style>${css.replace(/</g, '\\3c ')}</style>${xml}</div></foreignObject></svg>`;
  const source = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const file = name.replace(/[^a-z0-9-]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'finding';
  const download = (href, extension) => { const link = document.createElement('a'); link.href = href; link.download = `${file}.${extension}`; document.body.append(link); link.click(); link.remove(); };
  const image = new Image();
  image.onload = () => {
    try {
      const canvas = document.createElement('canvas'); canvas.width = width * 2; canvas.height = height * 2;
      const context = canvas.getContext('2d'); context.scale(2, 2); context.fillStyle = '#fff'; context.fillRect(0, 0, width, height); context.drawImage(image, 0, 0);
      download(canvas.toDataURL('image/png'), 'png');
    } catch { download(source, 'svg'); }
  };
  image.onerror = () => download(source, 'svg');
  image.src = source;
}
const EXPORT_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>';
function exportIcon(onClick, name) {
  const button = node('button', undefined, 'export-icon'); button.type = 'button';
  button.innerHTML = EXPORT_ICON;
  button.title = `Export ${name} (aggregated, no product names)`;
  button.setAttribute('aria-label', button.title);
  button.addEventListener('click', onClick);
  return button;
}
function exportButton(getElement, name, filtered = true) {
  return exportIcon(() => exportAggregated(getElement(), name, filtered), name);
}
function exportScale(q, result) {
  const svg = scaleSvg(q, result);
  const source = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const download = (href, extension) => {
    const link = document.createElement('a'); link.href = href; link.download = `Q${q.number}-${q.id}-scale.${extension}`;
    document.body.append(link); link.click(); link.remove();
  };
  const image = new Image();
  image.onload = () => {
    try {
      const canvas = document.createElement('canvas'); canvas.width = image.width * 2; canvas.height = image.height * 2;
      const context = canvas.getContext('2d'); context.scale(2, 2); context.drawImage(image, 0, 0);
      download(canvas.toDataURL('image/png'), 'png');
    } catch { download(source, 'svg'); }
  };
  image.onerror = () => download(source, 'svg');
  image.src = source;
}
function headlineFor(spec, q, result, rows) {
  if (spec.measure) {
    const measured = figureResult(figureSpecs[spec.measure], productGroups(rows));
    return { count: measured.matched.length, total: measured.eligible };
  }
  if (spec.options) {
    const matched = result.answered.filter(response => answerLabels(q, response).some(label => spec.options.includes(label)));
    return { count: matched.length, total: result.asked.length, rows: matched };
  }
  if (spec.only) {
    const matched = result.answered.filter(response => { const labels = answerLabels(q, response); return labels.length && labels.every(label => spec.only.includes(label)); });
    return { count: matched.length, total: result.asked.length, rows: matched };
  }
  return null;
}
const aiPattern = /\b(AI|KI|artificial intelligence|künstliche intelligenz|machine learning|LLM|large language model|generative|ambient|scribe|chatbot|NLP|natural language)\b/i;
function aiMentions(rows) {
  const found = [];
  for (const response of rows) {
    const snippets = [];
    for (const q of data.questions) {
      const text = response.answers[q.id];
      if (!text || q.legacy) continue;
      for (const line of String(text).split('\n')) {
        const match = line.match(aiPattern);
        if (!match) continue;
        const start = Math.max(0, match.index - 90);
        snippets.push(`Q${q.number}: ${start ? '…' : ''}${line.slice(start, match.index + 140).trim()}${match.index + 140 < line.length ? '…' : ''}`);
      }
    }
    if (snippets.length) found.push({ response, snippets: [...new Set(snippets)] });
  }
  return found;
}
function findingText(spec, q, result, headline) {
  const lines = [`${spec.title} (Q${q.number}, ${result.asked.length} products asked)`];
  if (headline) lines.push(`${headline.count} of ${headline.total} products ${spec.caption}`);
  for (const entry of result.bars) lines.push(`- ${entry.label}: ${entry.rows.length} of ${result.asked.length}`);
  if (result.noAnswer.length) lines.push(`- No answer: ${result.noAnswer.length}`);
  return lines.join('\n');
}
function copyButton(getText) {
  const button = node('button', 'Copy numbers', 'copy-button'); button.type = 'button';
  button.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(getText()); button.textContent = 'Copied'; }
    catch { button.textContent = 'Copy failed: select the text instead'; }
    setTimeout(() => { button.textContent = 'Copy numbers'; }, 2000);
  });
  return button;
}
function findingCard(spec, rows) {
  const card = node('article', undefined, 'finding-card');
  if (spec.aiMentions) {
    const found = aiMentions(rows);
    const aiTitle = node('div', undefined, 'finding-title'); aiTitle.append(node('h3', spec.title), exportButton(() => card, spec.title)); card.append(aiTitle);
    const figure = node('div', undefined, 'finding-figure');
    figure.append(node('strong', `${found.length} / ${rows.length}`), node('span', 'products mention AI, speech recognition or language models somewhere in their answers'));
    card.append(figure);
    const list = node('dl', undefined, 'open-answers ai-mentions');
    for (const item of found) list.append(node('dt', productLabel(item.response)), node('dd', item.snippets.slice(0, 4).join('\n')));
    const details = node('details'); details.append(node('summary', 'Show the passages'), list); card.append(details);
    return card;
  }
  const q = questionById.get(spec.question);
  if (!q) return card;
  const result = distribution(q, rows);
  const headline = spec.caption ? headlineFor(spec, q, result, rows) : null;
  const title = node('div', undefined, 'finding-title');
  const tools = node('span', undefined, 'finding-tools');
  tools.append(questionButton(q.id));
  if (scaleQuestions[q.id]) tools.append(exportIcon(() => exportScale(q, scaleResult(q, rows)), spec.title));
  else if (q.kind !== 'text') tools.append(exportButton(() => card, spec.title));
  title.append(node('h3', spec.title), tools);
  card.append(title);
  if (headline) {
    const figure = node('div', undefined, 'finding-figure');
    figure.append(node('strong', `${headline.count} / ${headline.total}`), node('span', `products ${spec.caption}`));
    card.append(figure);
    for (const extra of spec.also || []) {
      const value = headlineFor(extra, q, result, rows);
      card.append(node('p', `${value.count} / ${value.total} ${extra.caption.startsWith('of these') ? '' : 'products '}${extra.caption}`, 'finding-also'));
    }
  }
  const highlight = spec.options || spec.only || (figureSpecs[spec.measure]?.terms || []).filter(term => term.id === q.id).flatMap(term => term.labels);
  if (spec.hostingPie) hostingPie(card, q, result);
  else if (spec.costsStack) costsStack(card, q, result);
  else if (scaleQuestions[q.id]) scaleChart(card, q, rows, false);
  else if (q.kind === 'text') {
    const list = node('dl', undefined, 'open-answers');
    for (const response of sortedVendors(result.answered)) list.append(node('dt', productLabel(response)), node('dd', response.answers[q.id]));
    const details = node('details'); details.append(node('summary', `Show ${result.answered.length} written ${result.answered.length === 1 ? 'answer' : 'answers'}`), list);
    card.append(details);
  } else addDistributionBars(card, result, { highlight });
  const footer = node('div', undefined, 'finding-footer');
  footer.append(node('span', coverageNote(q, result), 'finding-note'), copyButton(() => findingText(spec, q, result, headline)));
  card.append(footer);
  return card;
}
function renderFindings(rows) {
  const groups = productGroups(rows);
  const productRows = groups.map(group => group.rows[0]);
  const vendorsCount = vendorGroups(productRows).length;
  const latest = productRows.reduce((max, response) => response.submitted > max ? response.submitted : max, '');
  const intro = node('div', undefined, 'finding-intro');
  intro.append(node('p', `${productRows.length} products · ${vendorsCount} vendors${latest ? ` · latest submission ${new Date(latest).toLocaleDateString()}` : ''}`, 'finding-base'));
  const nav = node('nav', undefined, 'finding-nav');
  const chapters = findingChaptersWithRest();
  for (const chapter of chapters) {
    const link = node('a', chapter.title); link.href = '#chapter-' + chapter.id;
    link.addEventListener('click', event => { event.preventDefault(); document.getElementById('chapter-' + chapter.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    nav.append(link);
  }
  intro.append(nav);
  const fragments = [intro];
  if (!productRows.length) { intro.append(node('p', 'No current-version submissions are available yet.')); return fragments; }
  const scoped = findingScope ? productRows.filter(response => response.scopes.includes(findingScope)) : productRows;
  const filter = node('div', undefined, 'module-chip-group finding-filter');
  filter.append(node('span', 'Show findings for', 'module-chip-title'));
  for (const [code, label] of [['', 'All products'], ...Object.entries(data.scopes)]) {
    const count = code ? productRows.filter(response => response.scopes.includes(code)).length : productRows.length;
    const chip = node('button', `${label} · ${count}`, 'module-chip'); chip.type = 'button';
    chip.setAttribute('aria-pressed', String(findingScope === code));
    chip.addEventListener('click', () => { findingScope = code; const y = window.scrollY; render(); window.scrollTo(0, y); });
    filter.append(chip);
  }
  fragments.push(filter);
  fragments.push(participationSection(vendorGroups(productRows)));
  fragments.push(compositionSection(productRows));
  for (const chapter of chapters) {
  const chapterSection = node('section', undefined, 'finding-chapter');
  chapterSection.id = 'chapter-' + chapter.id;
  chapterSection.append(node('h2', chapter.title, 'finding-chapter-title'));
  fragments.push(chapterSection);
  for (const dimension of chapter.dimensions) {
    if (dimension.link) {
      const row = node('div', undefined, 'finding-dimension finding-link');
      const button = node('button', undefined, 'finding-link-button'); button.type = 'button';
      button.append(node('h3', dimension.title), node('span', 'Open Product comparison →', 'finding-subgroup-headline'));
      button.addEventListener('click', () => { setActiveTab(dimension.link); window.scrollTo({ top: 0, behavior: 'smooth' }); });
      row.append(button);
      chapterSection.append(row);
      continue;
    }
    const section = node('details', undefined, 'finding-dimension');
    section.id = 'finding-' + dimension.id;
    section.open = openFindingSections.has(section.id);
    section.addEventListener('toggle', () => { if (section.open) openFindingSections.add(section.id); else openFindingSections.delete(section.id); });
    const heading = node('summary', undefined, 'finding-dimension-head');
    heading.append(node('h3', dimension.title));
    section.append(heading);
    dimension.groups.forEach((group, index) => {
      const sub = node('details', undefined, 'finding-subgroup');
      const key = `${dimension.id}-${index}`;
      sub.open = openFindingSections.has(key);
      const summary = node('summary');
      summary.append(node('h3', group.title));
      const lead = group.findings.find(spec => spec.caption && questionById.get(spec.question));
      if (lead) {
        const q = questionById.get(lead.question);
        const headline = headlineFor(lead, q, distribution(q, scoped), scoped);
        if (headline) summary.append(node('span', `${headline.count} / ${headline.total} ${lead.caption}`, 'finding-subgroup-headline'));
      }
      sub.append(summary);
      const grid = node('div', undefined, 'finding-grid');
      const fill = () => { if (!grid.children.length) for (const spec of group.findings) grid.append(findingCard(spec, scoped)); };
      if (sub.open) fill();
      sub.addEventListener('toggle', () => { if (sub.open) { openFindingSections.add(key); fill(); } else openFindingSections.delete(key); });
      sub.append(grid);
      section.append(sub);
    });
    chapterSection.append(section);
  }
  }
  return fragments;
}
function render() {
  const rows = filteredRows();
  const records = clinicalRecords(rows);
  const productNameGroups = groupingMap('clinicalProduct');
  const productNames = new Set(records.map(record => {
    const raw = `${record.developer} — ${record.name}`;
    return productNameGroups.get(normalizeOther(raw)) || raw;
  }));
  const summary = document.getElementById('summary');
  summary.replaceChildren();
  addSummaryMetric(summary, productGroups(rows).length, 'products', 'Company + solution name');
  addSummaryMetric(summary, rows.length, mode.value === 'latest_product' ? 'latest product submissions' : 'submissions including repeats', 'Current filters');
  addSummaryMetric(summary, records.length, 'reported offerings', `${productNames.size} grouped product names`);
  charts.replaceChildren(); providers.replaceChildren();
  renderPresentation(data.responses);
  renderProductComparison(productGroups(data.responses).map(group => group.rows[0]));
  renderOutreach();
  renderSubmissions();
  updateSubmissionBadge();
  // All questions at a glance has no filter bar: it always uses the latest submission per product.
  const productRows = productGroups(data.responses).map(group => group.rows[0]);
  if (!productRows.length) charts.append(node('p', 'No submissions use the current questionnaire version yet. Earlier test submissions are available in the Submissions tab.', 'empty'));
  else renderQuestionTables(productRows);
  if (!rows.length) {
    providers.append(node('p', data.responses.length ? 'No responses match these filters.' : 'No submissions use the current questionnaire version yet. Earlier test submissions are available in the Submissions tab.', 'empty'));
    return;
  }
  renderProviderAnswers(rows);
}
function renderQuestionTables(rows) {
  charts.append(renderQuestionOverview(rows));
  const sections = new Map();
  for (const q of data.questions) {
    if (q.legacy && !rows.some(r => r.answers[q.id] !== null)) continue;
    const key = q.legacy ? 'Earlier versions' : q.title.match(/^\d+\.\d+/)?.[0] || 'Other';
    if (!sections.has(key)) sections.set(key, []);
    sections.get(key).push(q);
  }
  let currentBlock = '';
  for (const [key, questions] of sections) {
    const block = key.startsWith('1.') ? 'core' : key.startsWith('2.') ? 'specific' : 'earlier';
    if (block !== currentBlock) {
      const divider = node('div', undefined, 'analysis-block-divider');
      divider.append(node('h2', block === 'core' ? 'Core questions · all vendors' : block === 'specific' ? 'Solution-specific questions' : 'Earlier questionnaire versions'));
      divider.append(node('p', block === 'specific' ? 'These questions were shown according to each provider’s solution scope and screening answers. Each question lists the providers who answered it.' : block === 'core' ? 'These questions are shared across solution scopes.' : 'Questions from older forms are shown separately.', 'muted'));
      charts.append(divider); currentBlock = block;
    }
    const section = node('details', undefined, 'section-group');
    section.open = openSections.has(key);
    section.addEventListener('toggle', () => section.open ? openSections.add(key) : openSections.delete(key));
    section.append(node('summary', `${key === 'Earlier versions' ? key : `${key} ${sectionNames[key] || ''}`} · ${questions.length} ${questions.length === 1 ? 'question' : 'questions'}`));
    for (const q of questions) section.append(questionChart(q, rows));
    charts.append(section);
  }
}
function renderProviderAnswers(rows) {
  for (const r of rows) {
    const card = node('details', undefined, 'card');
    card.append(node('summary', `${r.provider}${r.solution ? ' / ' + r.solution : ''} — response #${r.id}`));
    card.append(node('p', `${r.email} · ${new Date(r.submitted).toLocaleString()} · Scope: ${r.scopes.join(', ')} · Form version ${r.version}`, 'muted'));
    const list = node('dl');
    for (const q of data.questions) {
      if (q.legacy && r.answers[q.id] === null) continue;
      const missing = {
        notApplicable: 'Not applicable to this submission', screenUnanswered: 'Not shown: screening question unanswered',
        earlierForm: 'Not available in this form version', earlierRouting: 'Not recorded under earlier routing',
        retiredForm: 'Retired question', notRecorded: 'Not recorded',
      };
      list.append(node('dt', q.legacy ? `Earlier version. ${q.label}` : `Q${q.number}. ${q.label}`), node('dd', r.answers[q.id] === null ? missing[answerStatus(q, r)] || 'Not recorded' : r.answers[q.id] || 'Unanswered'));
    }
    card.append(list); providers.append(card);
  }
}
provider.addEventListener('change', render); scope.addEventListener('change', render); mode.addEventListener('change', render);
function setActiveTab(id) {
  activeTab = id;
  document.getElementById('detail-controls').hidden = id !== 'providers';
  document.getElementById('submission-actions').hidden = id !== 'submissions';
  for (const name of ['presentation', 'outreach', 'products', 'charts', 'providers', 'submissions']) {
    document.getElementById(name).hidden = name !== activeTab;
    document.getElementById(`${name}-tab`).setAttribute('aria-pressed', String(name === activeTab));
  }
  if (id === 'submissions') markSubmissionsSeen();
}
for (const id of ['presentation', 'outreach', 'products', 'charts', 'providers', 'submissions'])
  document.getElementById(`${id}-tab`).addEventListener('click', () => setActiveTab(id));
document.getElementById('cancel-delete').addEventListener('click', () => document.getElementById('delete-confirmation').close());
document.getElementById('confirm-delete').addEventListener('click', async () => {
  const button = document.getElementById('confirm-delete');
  const ids = [...selectedSubmissionIds];
  if (!ids.length) return;
  button.disabled = true;
  document.getElementById('delete-error').textContent = '';
  try {
    const response = await fetch(deleteUrl, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
      body: JSON.stringify({ ids }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const deleted = new Set((await response.json()).deleted_ids);
    data.submissions = data.submissions.filter(row => !deleted.has(row.id));
    data.responses = data.responses.filter(row => !deleted.has(row.id));
    deleted.forEach(id => selectedSubmissionIds.delete(id));
    if (!data.responses.some(row => row.provider === provider.value)) provider.value = '';
    document.getElementById('delete-confirmation').close();
    render();
  } catch {
    document.getElementById('delete-error').textContent = 'Deletion failed. No rows were removed from this view. Refresh and try again.';
  } finally { button.disabled = false; }
});
render();
