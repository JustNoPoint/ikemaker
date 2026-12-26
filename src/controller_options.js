'use strict';

// The "with options" questions for one state controller, and the text they produce. Used by the native
// zssControllers.insert command and by the Text Editor Viewer's staged draft; neither inserts anything here.
const { controllerAuthoringPlan, controllerAuthoringText, cnsControllerAuthoringText } = require('./controller_authoring');

// Undefined when any question is cancelled.
async function controllerTextWithOptions(vscode, controller, language, experience) {
  const required = (controller.params || []).filter((parameter) => parameter.required);
  const optional = (controller.params || []).filter((parameter) => !parameter.required);
  const pickedOptional = optional.length ? await vscode.window.showQuickPick(optional.map((parameter) => ({
    label: parameter.name,
    description: `Optional · ${parameter.placeholder || 'value'}`,
    parameter
  })), {
    title: `${controller.name} options`,
    placeHolder: `Required: ${required.map((parameter) => parameter.name).join(', ') || 'none'}. Select only optional fields needed by this use.`,
    canPickMany: true
  }) : [];
  if (pickedOptional === undefined) return undefined;
  const plan = controllerAuthoringPlan(controller, pickedOptional.map((item) => item.parameter.name));
  const values = {};
  for (const parameter of plan.parameters) {
    const value = await vscode.window.showInputBox({
      title: `${controller.name}.${parameter.name}`,
      prompt: `${parameter.required ? 'Required' : 'Selected optional'} IKEMEN option`,
      placeHolder: parameter.placeholder || 'value',
      validateInput: (input) => input.trim() ? undefined : `Enter a reviewed value for ${parameter.name}.`
    });
    if (value === undefined) return undefined;
    values[parameter.name] = value;
  }
  return language === 'ikemen-cns'
    ? cnsControllerAuthoringText(plan, values, experience)
    : controllerAuthoringText(plan, values, experience);
}

module.exports = { controllerTextWithOptions };
