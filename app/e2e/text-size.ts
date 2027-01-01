import type { Page } from "@playwright/test";

export async function doubleText(page: Page): Promise<void> {
  await page.evaluate(() => {
    const doubled = (value: string) =>
      value.endsWith("px") ? `${parseFloat(value) * 2}px` : value;
    for (const sheet of Array.from(document.styleSheets)) {
      const grow = (rules: CSSRuleList) => {
        for (const rule of Array.from(rules)) {
          if (rule instanceof CSSStyleRule) {
            for (const name of ["font-size", "line-height"]) {
              const value = rule.style.getPropertyValue(name);
              if (value !== "") {
                rule.style.setProperty(name, doubled(value), rule.style.getPropertyPriority(name));
              }
            }
          } else if (rule instanceof CSSGroupingRule) {
            grow(rule.cssRules);
          }
        }
      };
      grow(sheet.cssRules);
    }
  });
}
