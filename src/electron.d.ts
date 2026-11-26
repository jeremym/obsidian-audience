// The small part of Electron this plugin uses. Obsidian's desktop app provides Electron at run time.
declare module "electron" {
  export const shell: { openPath(path: string): Promise<string> };
  export const remote:
    | {
        dialog: {
          showOpenDialog(options: object): Promise<{ canceled: boolean; filePaths: string[] }>;
        };
      }
    | undefined;
}
