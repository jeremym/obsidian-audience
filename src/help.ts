// The explanations behind the “?” buttons in the settings screen.
// Plain words only: assume the reader has never heard of git, OKF or a terminal.

/** One block of an explanation: a paragraph, an example to copy, or a list of words and what they mean. */
export type HelpBlock = string | { example: string } | { terms: readonly (readonly [string, string])[] };

export interface HelpTopic {
  title: string;
  body: readonly HelpBlock[];
}

const PLACEHOLDER_INTRO =
  "Words in double curly brackets are placeholders. When the button is pressed, the plugin swaps each one for the " +
  "real value, and wraps it in quotes so that spaces in a folder name cause no trouble. You never need them for a simple command.";

export const HELP = {
  configNote: {
    title: "Config note",
    body: [
      "Every setting on this screen is also written into one ordinary note in your vault.",
      "The note is laid out so that an AI can read it and tell you, in plain words, what is set up. " +
        "You can ask an AI to change your setup by editing that note, and the change shows up here.",
      "It works both ways: change something on this screen and the note is rewritten to match.",
      "One safety rule: if a command, a project link or the terminal setting is changed in the note rather than on " +
        "this screen, it will not run until you approve it here. An AI cannot approve its own change.",
    ],
  },
  configPath: {
    title: "Where the config note lives",
    body: [
      "The name of the note, and the folder it is in, inside your vault.",
      "“Move it” asks for the new place and tells you exactly what will happen before anything changes: " +
        "the note is created at the new place, your settings go with it, and the old note is removed.",
      "You can also move or rename the note in Obsidian’s file list like any other note. The plugin follows it.",
    ],
  },
  walkthrough: {
    title: "Walk me through my setup",
    body: [
      "Opens a terminal window in your vault, starts an AI there, and asks it to read the config note and explain your setup to you.",
      "It needs an AI command-line tool, such as Claude Code, installed on this computer. " +
        "Which tool is used is set under Advanced, in “Walkthrough command”.",
    ],
  },
  flag: {
    title: "Files to flag",
    body: [
      "Obsidian’s file list only shows notes and a few other kinds of file. Scripts, spreadsheets, databases and many " +
        "others can sit in a folder without you ever seeing them.",
      "This plugin puts a “!” badge with a number on any folder that holds such files. " +
        "Click the badge to see the files, open one, or start an AI in that folder.",
      "The switches below choose which kinds of file count. Any other file Obsidian cannot show is flagged too, " +
        "unless its name is in “Names to ignore”.",
    ],
  },
  badgeColor: {
    title: "Badge colour",
    body: [
      "The colour of the “!” badge in the file list, and of the count at the bottom of the window.",
      "The named colours come from your Obsidian theme, so they suit both light and dark mode. " +
        "“Subtle grey” is the quietest. Or pick any colour you like with the colour box.",
      "The text on the badge switches between dark and white by itself so it stays readable.",
    ],
  },
  ignore: {
    title: "Names to ignore",
    body: [
      "Anything listed here is skipped completely: it is never flagged and never counted.",
      "Write one entry per line. You can also put several on one line with commas between them.",
      {
        terms: [
          ["node_modules", "A plain name skips every file or folder with exactly that name, wherever it is in the vault."],
          ["*.pyc", "A star, a dot and an extension skips every file that ends that way."],
        ],
      },
      "The switches above are shortcuts for this list. Switching “Flag media files” off adds every image, sound and " +
        "video extension here, on one line. Switching it back on removes them again. Entries you typed yourself are never touched.",
      "You can mix the two. For example, leave “Flag data files” on and add *.lock here: the switch then says " +
        "“On, except *.lock”.",
      "“Restore defaults” puts this list, and so the switches, back to how they were when the plugin was installed.",
    ],
  },
  markers: {
    title: "Folder labels",
    body: [
      "A folder label is a small tag shown beside a folder’s name in the Audience tab. " +
        "It tells you at a glance that the folder is set up in a particular way.",
      "You say which files prove it. If a folder contains every file you list, it gets the label. Nothing else changes: " +
        "labels are only a hint for you.",
      "Two labels come ready-made, and you can remove or change both:",
      {
        terms: [
          [
            "OKF bundle",
            "OKF stands for Open Knowledge Format. It is one way of laying out a folder of notes so that an AI can find " +
              "its way around: a note named index.md that maps the folder, and a note named log.md that records what " +
              "changed. A folder with both gets this label.",
          ],
          [
            "Agent playbook",
            "A note named agent-playbook.md holds instructions telling an AI how to work in that folder. " +
              "A folder with that note gets this label.",
          ],
        ],
      },
      "You do not have to use OKF or playbooks. If your folders follow another layout, add your own label for it.",
    ],
  },
  markerFiles: {
    title: "Files that must be there",
    body: [
      "File names, separated by commas. A folder gets the label only when it contains all of them.",
      "Capital letters do not matter. Only the folder itself is checked, not the folders inside it.",
      { example: "index.md, log.md" },
    ],
  },
  commands: {
    title: "Start-an-AI buttons",
    body: [
      "Each box below is one button. The buttons appear in the menu behind a folder’s “!” badge, in the right-click " +
        "menu of any folder or note under “Audience”, and in the Audience tab.",
      "Pressing a button opens a terminal window (the text-only window where command-line tools run), moves to the " +
        "right folder, and types the command line for you. The AI tool then starts in that folder, ready to work on its files.",
      "The buttons that come with the plugin start Claude Code and Codex. Those tools must already be installed on this computer.",
      "A button whose command was changed outside this screen will not run until you approve it here.",
    ],
  },
  commandName: {
    title: "Button text",
    body: ["The words on the button. Keep them short, for example “Claude here”. A box with no button text is not shown anywhere yet."],
  },
  commandWhere: {
    title: "Where it runs",
    body: [
      "The folder the terminal window opens in. An AI tool works on the files in the folder it is started in.",
      {
        terms: [
          ["In the vault folder", "The folder of notes you clicked. Choose this to have an AI work on your notes and the files beside them."],
          [
            "In the linked project folder",
            "The folder elsewhere on your disk that holds the project’s real files, as set under “Linked projects”. " +
              "If the folder you clicked has no link yet, you are asked for one first.",
          ],
          [
            "In a new worktree (advanced)",
            "For projects kept in git, a tool that records every change to a project. A worktree is a second copy of " +
              "the project’s files in its own folder, on its own branch (a separate line of changes). The AI works in " +
              "that copy, so your main copy stays untouched until you decide to merge the changes in. " +
              "Skip this unless you already use git. If a linked project folder is not kept in git, which is common " +
              "and fine, these buttons are hidden for it.",
          ],
        ],
      },
    ],
  },
  commandRun: {
    title: "Command line",
    body: [
      "Exactly what gets typed into the terminal window. For most people this is just the name of the tool:",
      { example: "claude" },
      PLACEHOLDER_INTRO,
      {
        terms: [
          ["{{folder}}", "The vault folder you clicked, as a full path on disk."],
          ["{{project}}", "The linked project folder. Empty if there is no link."],
          ["{{vault}}", "The top folder of your whole vault."],
          ["{{file}}", "The file you clicked, if you started from a file. Otherwise empty."],
        ],
      },
      "An example that starts Claude Code and asks it about the file you clicked:",
      { example: "claude \"Explain what\" {{file}} \"does\"" },
    ],
  },
  commandHelp: {
    title: "Help text",
    body: [
      "Your own explanation of what the button does. It appears when you hold the mouse over the button, " +
        "and in the config note, so an AI reading the note can explain the button to you.",
    ],
  },
  projects: {
    title: "Linked projects",
    body: [
      "Your vault often holds the notes about a project, while the project’s real files, such as its code, live in a " +
        "different folder on your disk.",
      "A link tells the plugin which folder on your disk goes with which folder in your vault. " +
        "Buttons set to run “in the linked project folder” then open there instead of in the notes.",
      { example: "Vault folder “My App”   →   ~/Projects/my-app" },
      "A link also covers every folder inside the vault folder. The ~ at the start of a path means your home folder.",
      "You do not have to add links here. The first time you press a project button on a folder with no link, " +
        "you are asked to choose the folder.",
      "A link added outside this screen will not be used until you approve it here.",
    ],
  },
  projectsRoot: {
    title: "Where your projects usually live",
    body: [
      "Optional. If most of your projects sit in one folder, put it here and the plugin will guess the link for you.",
      "With ~/Projects here, linking the vault folder “My App” suggests ~/Projects/my-app if that folder exists. " +
        "You can always change the guess before saving.",
    ],
  },
  audience: {
    title: "Who each note is for",
    body: [
      "Some notes are written for you to read. Others are written for an AI agent: instructions, logs, memory. " +
        "When both kinds pile up in one vault it gets hard to find your own.",
      "This plugin sorts them. Each note can carry a mark saying who it is for, and the Audience tab then lists " +
        "them as For me, For AI and Unsorted.",
      "You mark a note from its right-click menu under “Audience”, or mark a whole folder with a folder rule below.",
    ],
  },
  property: {
    title: "Property name",
    body: [
      "A property is a labelled value at the very top of a note. Obsidian shows properties in a box above the text.",
      "This plugin reads one property to learn who a note is written for. Its value is “human” (for you), " +
        "“ai” (for an AI agent) or “both”. A note without it is listed as Unsorted.",
      "Leave the name as “audience” unless your vault already uses that word for something else.",
    ],
  },
  rules: {
    title: "Folder rules",
    body: [
      "A folder rule marks every file in a folder at once, so you do not have to mark notes one by one.",
      {
        terms: [
          ["This exact folder", "Applies to one folder, written as its full path in the vault, for example Work/Logs."],
          ["Any folder with this name", "Applies to every folder with that name, wherever it is, for example every folder called for-the-human."],
        ],
      },
      "A note’s own property always wins over a rule. If two rules could apply, the one on the closest folder wins.",
    ],
  },
  terminal: {
    title: "Terminal app",
    body: [
      "The terminal is the text-only window that command-line tools, including AI tools, run in.",
      "Leave this empty to use the one that comes with your computer (called Terminal on a Mac).",
      "To use a different terminal app, write the command that opens it. Put {{script}} where the file to run goes. " +
        "The plugin writes a small temporary file with the steps, and {{script}} is swapped for that file’s path.",
      "The quickest way is a button under the box: it lists the terminal apps found on this computer, and one " +
        "click fills in the right command. The one in use is highlighted.",
      { example: "open -a iTerm {{script}}" },
      "Warp and Hyper are not offered, because they cannot be told to run a file from outside the app.",
      "On Windows the file is a PowerShell script, and the choices are a PowerShell window or Windows Terminal. " +
        "Windows support is new and has not been tested on a Windows computer yet.",
    ],
  },
  worktreePath: {
    title: "Where new worktrees go",
    body: [
      "This only matters for buttons set to run “in a new worktree”. If you do not use git, ignore it.",
      "A worktree is a second copy of a project’s files, in its own folder, on its own branch (a separate line of " +
        "changes). This setting is the recipe for naming that folder each time one is made.",
      "The recipe is a path with placeholders, which are swapped for real values when the worktree is made:",
      {
        terms: [
          ["{{project}}", "The full path of the linked project folder."],
          ["{{projectName}}", "Just the project folder’s name, without the path."],
          ["{{branch}}", "The branch name you type when you press the button."],
        ],
      },
      "The starting recipe puts worktrees in a folder right beside the project, named after it with “.worktrees” on the end. " +
        "The line under the box shows what your recipe comes out as.",
    ],
  },
  walkthroughCommand: {
    title: "Walkthrough command",
    body: [
      "The command line behind the “Walk me through my setup” button.",
      "{{prompt}} is swapped for the request the plugin sends, which asks the AI to read the config note and explain it.",
      "Change the first word to use a different AI tool:",
      { example: "codex {{prompt}}" },
    ],
  },
} as const satisfies Record<string, HelpTopic>;

export type HelpKey = keyof typeof HELP;
