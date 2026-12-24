const CLOSES: Readonly<Record<string, string>> = { "(": ")", "{": "}" };

/** One simple command: its words without their quotes, the files its output goes into, and how many subshells it is in. */
export type Command = { words: string[]; writes: string[]; depth: number };

/** Bash here-documents and PowerShell here-strings hold text, not commands. */
const withoutHereText = (source: string): string =>
  source
    .replace(/<<-?[ \t]*(["']?)(\w+)\1([^\n]*)\n(?:[\s\S]*?\n)??[ \t]*\2(?=\s|\)|$)/gu, "$3\n")
    .replace(/@(["'])\r?\n[\s\S]*?\r?\n\1@/gu, "_");

/**
 * Splits a command line into its simple commands, including those inside `$(...)`, `{...}` and backticks.
 * A nested command leaves `_` in the word that holds it.
 * It is a reading aid for well-meant commands, not a full shell parser.
 */
export function simpleCommands(text: string, powershell: boolean): Command[] {
  const source = withoutHereText(text);
  const escape = powershell ? "`" : "\\";
  const found: Command[] = [];
  let i = 0;
  let depth = 0;

  /** Reads commands up to the closing character and leaves `i` on it. */
  function readUntil(close: string): void {
    let command: Command = { words: [], writes: [], depth };
    let word: string | null = null;
    let isOutput = false;
    const add = (part: string): void => void (word = (word ?? "") + part);
    const endWord = (): void => {
      if (word === null) return;
      command[isOutput ? "writes" : "words"].push(word);
      word = null;
      isOutput = false;
    };
    const endCommand = (): void => {
      endWord();
      if (command.words.length || command.writes.length) found.push(command);
      command = { words: [], writes: [], depth };
      isOutput = false;
    };
    const nested = (open: number, until: string): void => {
      i = open + 1;
      const isSubshell = until !== "}";
      if (isSubshell) depth++;
      readUntil(until);
      if (isSubshell) depth--;
      add("_");
    };
    const doubleQuoted = (): void => {
      add("");
      for (i++; i < source.length && source[i] !== '"'; i++) {
        const escapes = source[i] === escape && (powershell || '"$`\\\n'.includes(source[i + 1] ?? ""));
        if (escapes) add(source[++i] ?? "");
        else if (source.startsWith("$(", i)) nested(i + 1, ")");
        else add(source[i]!);
      }
    };
    const redirect = (): void => {
      const [sign, stream] = /^>{1,2}\|?&?(\d+|-)?/u.exec(source.slice(i, i + 20))!;
      // In `2>x`, the 2 is not a word of the command. In `>&2`, the 2 is not a file.
      if (/^(?:\d|\*)$/u.test(word ?? "")) word = null;
      endWord();
      isOutput = !(sign.includes("&") && stream);
      i += (isOutput ? sign.length - (stream?.length ?? 0) : sign.length) - 1;
    };

    for (; i < source.length && source[i] !== close; i++) {
      const char = source[i]!;
      if (char === escape) {
        const next = source[++i] ?? "";
        if (next !== "\n" && next !== "\r") add(next);
      } else if (char === "'") {
        const end = source.indexOf("'", i + 1);
        add(source.slice(i + 1, end === -1 ? undefined : end));
        i = end === -1 ? source.length : end;
      } else if (char === '"') doubleQuoted();
      else if (char === "`") nested(i, "`");
      else if (CLOSES[char]) nested(i, CLOSES[char]);
      else if (char === "#" && word === null) {
        while (i + 1 < source.length && source[i + 1] !== "\n") i++;
      } else if (";|&\n)}".includes(char)) endCommand();
      else if (char === ">") redirect();
      else if (char === "<" || /\s/u.test(char)) endWord();
      else add(char);
    }
    endCommand();
  }

  readUntil("");
  return found;
}
