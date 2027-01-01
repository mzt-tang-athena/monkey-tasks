// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const checkFile = require('eslint-plugin-check-file');
const fs = require('node:fs');
const path = require('node:path');

// Each folder in src/features gets its own zone, so a new feature is
// fenced off with no config change.
const features = fs.readdirSync(path.join(__dirname, 'src/features'));
const shared = ['components', 'hooks', 'lib', 'stores', 'theme', 'types', 'utils'].map(
  (dir) => `./src/${dir}`,
);

// The ADR 0012 margin rule, the worklet default rule and the ADR 0037
// file system rule. Every
// block below that sets `no-restricted-syntax` or `no-restricted-imports`
// repeats them, because a later block replaces the options of an
// earlier one for every file both match.
const marginRule = {
  selector:
    'Property[key.name=/^margin(Top|Bottom|Left|Right|Vertical|Horizontal|Start|End)?$/], Property[key.value=/^margin(Top|Bottom|Left|Right|Vertical|Horizontal|Start|End)?$/]',
  message:
    'Spacing ownership: do not set a margin in a style. The container owns the gaps with `gap` or symmetric padding (see docs/adr/0012-spacing-ownership-rule.md).',
};
// A worklet unpacks its closure in its body, so on the UI thread a
// default parameter cannot read a module value. The 1.0 sheet drag
// crashed on one (ticket 20261118-sheet-drag-crash).
const workletDefaultRule = {
  selector:
    ':function[body.body.0.directive="worklet"] > AssignmentPattern',
  message:
    'A worklet takes no default parameter: on the UI thread it runs before the closure exists. Default the value in the body with `??`.',
};
const fileSystemPath = {
  name: 'expo-file-system/legacy',
  message:
    'Only src/lib/vault/adapters/saf.ts imports it. Use the reader from useVault() (ADR 0037, ADR 20261210-how-the-app-writes-the-vault).',
};
// Only the vault lane may hold the writer (ADR
// 20261210-how-the-app-writes-the-vault). A reader cannot call `write`,
// and this keeps a file from importing the writer to get around it.
const writerPath = {
  group: ['@/lib/vault/writer', '**/vault/writer'],
  message:
    'Only the vault lane holds the writer. Run the write as a lane job (ADR 20261210-how-the-app-writes-the-vault).',
};
// tsc stops a `.write` on a reader, not a cast back to the writer. A
// type alias hides the cast from the one selector, so the alias itself
// is banned too. `as unknown as` still gets past any lint.
const writerCastRules = [
  {
    selector: 'TSAsExpression TSTypeReference Identifier[name="VaultWriter"]',
    message:
      'Only lib/vault casts a reader to the writer. Run the write as a lane job (ADR 20261210-how-the-app-writes-the-vault).',
  },
  {
    selector:
      'TSTypeAliasDeclaration > TSTypeReference > Identifier[name="VaultWriter"]',
    message:
      'Only lib/vault names the writer type. Run the write as a lane job (ADR 20261210-how-the-app-writes-the-vault).',
  },
];
// The palette reaches a component through the provider, never as a
// module constant (ADR 20261111-runtime-theme-provider). A baked sheet
// cannot repaint.
const colorsPath = {
  name: '@/theme/tokens',
  importNames: ['colors'],
  message:
    'Read the palette from useTheme or useThemedStyles (ADR 20261111-runtime-theme-provider).',
};

// Motion lives in surfaces (ADR 0046). Each list below is one ban, and
// the blocks further down combine them by folder.
const motionMessage = (what) => `${what} Use the surfaces in src/components/motion (ADR 0046).`;
const gestureHooks = [
  'GestureDetector',
  'InterceptingGestureDetector',
  'VirtualGestureDetector',
  'useCompetingGestures',
  'useExclusiveGestures',
  'useFlingGesture',
  'useHoverGesture',
  'useLongPressGesture',
  'useManualGesture',
  'useNativeGesture',
  'usePanGesture',
  'usePinchGesture',
  'useRotationGesture',
  'useSimultaneousGestures',
  'useTapGesture',
];
const oldMotionPaths = [
  {
    name: 'react-native',
    importNames: [
      'Animated',
      'PanResponder',
      'Pressable',
      'TouchableOpacity',
      'TouchableHighlight',
      'TouchableWithoutFeedback',
      'ScrollView',
    ],
    message: motionMessage(
      "React Native's animation, responder, press and scroll exports are retired. Press with gesture handler's Pressable, scroll with MotionScrollView.",
    ),
  },
  { name: '@/lib/swipe', importNames: ['swipeProps'], message: motionMessage('The swipe tripwire is retired.') },
];
const textInputPath = {
  name: 'react-native',
  importNames: ['TextInput'],
  message:
    'Use TextInput from @/components/ui/text-input. In a sheet, this one puts typed letters out of order on Android (ADR 20261229-one-text-input-for-the-app).',
};
const nativeAutoFocusRule = {
  selector: 'JSXAttribute[name.name="autoFocus"]',
  message:
    "React Native's own autoFocus loses the first letters on Android. Take focus with useSelfFocus (ADR 20261229-a-field-focuses-itself-once-its-text-is-in).",
};
const gestureBuilderPath = {
  name: 'react-native-gesture-handler',
  importNames: ['Gesture'],
  message: motionMessage('The gesture builder API is retired.'),
};
const workletPaths = [
  { name: 'react-native-worklets', message: motionMessage('Only the motion folders cross threads.') },
  {
    name: 'react-native-gesture-handler',
    importNames: gestureHooks,
    message: motionMessage('Only the motion folders build gestures.'),
  },
];
const internalPattern = {
  group: ['@/components/motion/internal', '@/components/motion/internal/*'],
  message: motionMessage('The internal folder is private to src/components/motion.'),
};
const featurePaths = (allowGestures) => [
  { name: 'react-native-reanimated', message: motionMessage('Features and routes write no worklet.') },
  { name: 'react-native-worklets', message: motionMessage('Features and routes write no worklet.') },
  {
    name: 'react-native-gesture-handler',
    allowImportNames: ['Pressable', ...allowGestures],
    message: motionMessage('Features and routes import only Pressable from gesture handler.'),
  },
  {
    name: '@/lib/motion/entrances',
    allowImportNames: ['markLanded'],
    message: motionMessage('Features import only markLanded from the entrances.'),
  },
  {
    name: '@/lib/motion/progress',
    allowImportNames: ['useProgress', 'Progress'],
    message: motionMessage('Features import only useProgress and Progress from the clocks.'),
  },
];
const featurePattern = {
  regex: '^@/lib/motion/(?!(tokens|entrances|progress)$)',
  message: motionMessage('Features import only the tokens, the landed mark and the clock from lib/motion.'),
};

/** The `no-restricted-imports` options for one folder. */
function importBans({
  fileSystem = true,
  internal = true,
  worklets = true,
  feature = null,
  writer = true,
  textInput = true,
}) {
  const paths = [colorsPath, ...oldMotionPaths];
  if (fileSystem) {
    paths.push(fileSystemPath);
  }
  if (textInput) {
    paths.push(textInputPath);
  }
  const patterns = [];
  if (writer) {
    patterns.push(writerPath);
  }
  // A feature bans every gesture handler export but Pressable, which
  // covers the builder and the hooks, so each banned import reports once.
  if (feature) {
    paths.push(...featurePaths(feature.allowGestures));
  } else {
    paths.push(gestureBuilderPath);
    if (worklets) {
      paths.push(...workletPaths);
    }
  }
  if (internal) {
    patterns.push(internalPattern);
  }
  if (feature) {
    patterns.push(featurePattern);
  }
  return ['error', { paths, patterns }];
}

const touchListenerRule = {
  selector: "CallExpression[callee.property.name='addEventListener'][arguments.0.value=/^touch/]",
  message: motionMessage('Only MotionScrollView listens for touches.'),
};
const motionSyntaxRules = [
  {
    selector: 'JSXAttribute[name.name=/^onPointer(Down|Move|Up|Cancel)$/]',
    message: motionMessage('Gesture handler reads the pointer.'),
  },
  {
    selector: 'ObjectExpression > Property[key.name=/^onPointer(Down|Move|Up|Cancel)$/]',
    message: motionMessage('Gesture handler reads the pointer.'),
  },
  {
    selector: "MemberExpression[object.name='AccessibilityInfo'][property.name='isReduceMotionEnabled']",
    message: motionMessage("Every animation passes ReduceMotion.System; read the switch with Reanimated's useReducedMotion."),
  },
  {
    selector:
      "JSXOpeningElement[name.name=/^(SectionList|FlatList)$/]:not(:has(JSXAttribute[name.name='renderScrollComponent']))",
    message: motionMessage('A list scrolls with renderScrollComponent={renderMotionScroll}.'),
  },
];

const stepMessage = (what) => `${what} (ADR 20270102-a-stall-ends-with-its-step).`;
const caseStepRules = [
  {
    selector:
      "ImportDeclaration[source.value=/^react(-dom.test-utils)?$/] > ImportSpecifier[imported.name='act'], MemberExpression[object.name='React'][property.name='act']",
    message: stepMessage('Import act from @testing-library/react, which ends it when a test stalls'),
  },
  {
    selector: 'Identifier[name=/^onTest(Finished|Failed)$/]',
    message: stepMessage('Use afterEach: a stall in this hook breaks the tests after it'),
  },
  {
    selector:
      'CallExpression[callee.name=/^before(Each|All)$/] > :function > :function.body, CallExpression[callee.name=/^before(Each|All)$/] > :function > BlockStatement > ReturnStatement > :function',
    message: stepMessage('Use afterEach or afterAll: a stall in a returned cleanup breaks the tests after it'),
  },
];

const testHookRule = {
  selector:
    'MemberExpression:matches([property.name=/^__(crash|setTheme|vault)$/], [property.value=/^__(crash|setTheme|vault)$/])',
  message:
    'The app installs its test hooks after the page loads. Read one through testHook in e2e/test-hooks.ts, which waits for it.',
};

module.exports = defineConfig([
  expoConfig,
  {
    rules: {
      // Spacing ownership (docs/adr/0012): a child never declares
      // spacing outside itself, so no style sets a margin on any side.
      // The container owns the gaps: a `gap`, or symmetric padding.
      'no-restricted-syntax': [
        'error',
        marginRule,
        workletDefaultRule,
        ...writerCastRules,
      ],
    },
  },
  {
    // Import boundaries (ADR 0039): code flows from the shared folders
    // to the features to the routes, and type-only imports count. The
    // node resolver from eslint-config-expo cannot read the `@/` alias,
    // and the zones then skip those imports without a word, so the
    // TypeScript resolver comes first.
    files: ['src/**/*.{ts,tsx}'],
    settings: {
      'import/resolver': {
        typescript: { project: './tsconfig.json' },
        node: true,
      },
    },
    rules: {
      'import/no-restricted-paths': [
        'error',
        {
          zones: [
            ...features.map((name) => ({
              target: `./src/features/${name}`,
              from: './src/features',
              except: [`./${name}`],
              message: 'A feature never imports another feature (ADR 0039).',
            })),
            {
              target: './src/features',
              from: './src/app',
              message: 'A feature never imports a route (ADR 0039).',
            },
            {
              target: shared,
              from: ['./src/features', './src/app'],
              message: 'Shared code never imports a feature or a route (ADR 0039).',
            },
            {
              target: ['./src/lib', './src/utils', './src/types', './src/theme'],
              from: ['./src/components', './src/hooks', './src/stores'],
              message: 'lib, utils, types and theme sit at the bottom (ADR 0039).',
            },
            {
              // The adapter is typed as the writer, so a file that
              // imports it can write without the lane. Tests build the
              // memory vault, so they keep the import.
              target: [
                './src/!(lib)/**/!(*.test).ts',
                './src/!(lib)/**/!(*.test).tsx',
                './src/lib/!(*.test).{ts,tsx}',
                './src/lib/!(vault)/**/!(*.test).ts',
                './src/lib/!(vault)/**/!(*.test).tsx',
              ],
              from: [
                path.join(__dirname, 'src/lib/vault/adapters/*'),
                path.join(__dirname, 'src/lib/vault/writer.*'),
              ],
              message:
                'Only lib/vault and its tests import a vault adapter or the writer, static or dynamic. Use the reader from useVault() (ADR 20261210-how-the-app-writes-the-vault).',
            },
          ],
        },
      ],
    },
  },
  {
    // Every file call goes through the vault adapter (ADR 0037), so
    // only the SAF adapter talks to the folder. Tests mock the module
    // with vi.mock, which is not an import. Motion lives in surfaces
    // (ADR 0046): no file in src uses the retired motion paths, and
    // only the motion folders cross threads or build gestures.
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': importBans({}),
      'no-restricted-syntax': [
        'error',
        marginRule,
        workletDefaultRule,
        ...motionSyntaxRules,
        touchListenerRule,
        ...writerCastRules,
        ...caseStepRules,
      ],
    },
  },
  {
    files: ['src/lib/vault/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': importBans({ writer: false }),
      'no-restricted-syntax': [
        'error',
        marginRule,
        workletDefaultRule,
        ...motionSyntaxRules,
        touchListenerRule,
        ...caseStepRules,
      ],
    },
  },
  {
    files: ['src/lib/vault/adapters/saf.ts'],
    rules: {
      'no-restricted-imports': importBans({ fileSystem: false, writer: false }),
    },
  },
  {
    files: ['src/lib/motion/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': importBans({ worklets: false }),
    },
  },
  {
    files: ['src/components/motion/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': importBans({ internal: false, worklets: false }),
    },
  },
  {
    files: ['src/components/motion/scroll-view.tsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        marginRule,
        workletDefaultRule,
        ...motionSyntaxRules,
        ...writerCastRules,
        ...caseStepRules,
      ],
    },
  },
  {
    // Features and routes write no worklet. They pass data and plain
    // functions to the surfaces.
    files: ['src/features/**/*.{ts,tsx}', 'src/app/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': importBans({ feature: { allowGestures: [] } }),
    },
  },
  {
    // The root layout wraps the app in the gesture root, and a feature
    // test that renders a sheet on Android wraps its screen the same way.
    files: ['src/app/_layout.tsx', 'src/features/**/*.test.tsx'],
    rules: {
      'no-restricted-imports': importBans({
        feature: { allowGestures: ['GestureHandlerRootView'] },
      }),
    },
  },
  {
    files: ['src/components/ui/text-input.tsx', 'src/theme/theme-provider.test.tsx'],
    rules: {
      'no-restricted-imports': importBans({ textInput: false }),
    },
  },
  {
    files: ['src/features/journal/components/block-editor.tsx'],
    rules: {
      'no-restricted-imports': importBans({
        feature: { allowGestures: [] },
        textInput: false,
      }),
    },
  },
  {
    files: ['src/components/ui/text-input.tsx', 'src/features/journal/components/block-editor.tsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        marginRule,
        workletDefaultRule,
        ...motionSyntaxRules,
        touchListenerRule,
        ...writerCastRules,
        nativeAutoFocusRule,
      ],
    },
  },
  {
    // File and folder names use kebab-case (ADR 0039). Route files
    // under src/app keep the names expo-router needs.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/app/**'],
    plugins: { 'check-file': checkFile },
    rules: {
      'check-file/filename-naming-convention': [
        'error',
        { 'src/**/*.{ts,tsx}': 'KEBAB_CASE' },
        { ignoreMiddleExtensions: true },
      ],
      'check-file/folder-naming-convention': ['error', { 'src/!(app)/**/': 'KEBAB_CASE' }],
    },
  },
  {
    // A test declares its vi.mock calls first and imports the modules
    // they replace after them, so the reader sees the mocks first.
    // Vitest hoists the mocks either way.
    files: ['**/*.test.ts', '**/*.test.tsx'],
    rules: {
      'import/first': 'off',
    },
  },
  {
    // The Playwright suite holds no React code. Its fixtures hand
    // their value on through a callback named `use`, which the hooks
    // rule would read as React's `use`.
    files: ['e2e/**/*.ts'],
    rules: {
      'react-hooks/rules-of-hooks': 'off',
      'no-restricted-syntax': [
        'error',
        marginRule,
        workletDefaultRule,
        ...writerCastRules,
        testHookRule,
      ],
    },
  },
  {
    files: ['src/lib/task-db/*.ts'],
    settings: {
      'import/core-modules': [
        'expo-sqlite-web/SyncSerializer',
        'expo-sqlite-web/WorkerChannel',
        'expo-sqlite-web/wa-sqlite/AccessHandlePoolVFS',
        'expo-sqlite-web/wa-sqlite/sqlite-api',
        'expo-sqlite-web/wa-sqlite/wa-sqlite',
        'expo-sqlite-web/wa-sqlite/wa-sqlite.wasm',
      ],
    },
  },
  {
    ignores: ['dist/*', 'e2e/playwright-report/*', 'e2e/test-results/*'],
  },
]);

