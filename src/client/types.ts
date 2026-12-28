/**
 * Runtime types for the IDE view. The host context `ctx` is loosely typed here
 * (matching the trajectory plugin convention): the `inject` array names the
 * services the boot kernel resolves before calling `apply`, and the kernel
 * shapes `ctx` accordingly. We type only what we touch.
 */
import type { ReactNode } from 'react'

/** Session identifiers are opaque strings on the wire. */
export type SessionId = string

/** Result shape of a workspace-files Remote call: ok/value or an error. */
export type RemoteResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }

/** A file or directory coordinate on the local filesystem or an execution host.
 *  DSH 0.4 (`v0.4.0-alpha.2`) changed all six workspaceFiles RPCs from
 *  `(sessionId, path: string, …)` to `(sessionId, location: WorkspaceLocation, …)`,
 *  enforcing an absolute `location.path` and an optional `hostId` (omitted for
 *  the local filesystem). The gateway validates this object with a STRICT zod
 *  codec — passing a bare string fails with:
 *    typert gateway: workspaceFiles/list: wire field "location" failed boundary validation */
export interface WorkspaceLocation {
  readonly hostId?: string
  readonly path: string
}

/** Build a WorkspaceLocation from a path and optional execution-host id. */
export function workspaceLocation(path: string, hostId?: string): WorkspaceLocation {
  return hostId === undefined ? { path } : { hostId, path }
}

/** The workspace-files Remote face bound under `ctx.remote.workspaceFiles`.
 *
 *  DSH 0.1.7 renamed the binary reader `readAll` → `readBytes` and changed
 *  its result `data` from a base64 string to a native `Uint8Array`.
 *  DSH 0.4 moved every method to `(sessionId, location: WorkspaceLocation, …)`
 *  with absolute paths, and `changes` now returns a `RemoteStreamHandle` that
 *  the official callers wrap in `ctx.remote.$stream(...)` for reconnect
 *  supervision; this plugin does the same in IdeView. */
export interface WorkspaceByteReadOptions {
  readonly range?: { readonly offset?: number; readonly length?: number }
  readonly baseFile?: string
}
export interface WorkspaceFilesRemote {
  stat(sessionId: SessionId, location: WorkspaceLocation, signal?: AbortSignal): Promise<RemoteResult<WorkspaceFileStat>>
  read(sessionId: SessionId, location: WorkspaceLocation, range: { offset?: number; limit?: number }, signal?: AbortSignal): Promise<RemoteResult<WorkspaceFileText>>
  readBytes(sessionId: SessionId, location: WorkspaceLocation, options: WorkspaceByteReadOptions, signal?: AbortSignal): Promise<RemoteResult<WorkspaceFileBytes>>
  list(sessionId: SessionId, location: WorkspaceLocation, signal?: AbortSignal): Promise<RemoteResult<WorkspaceDirectoryListing>>
  /** Returns a RemoteStreamHandle on DSH 0.4+ (async-iterable); OLDER DSH versions
   *  returned a plain AsyncIterable. Both are consumed by IdeView through
   *  ctx.remote.$stream when available. */
  changes(sessionId: SessionId, location: WorkspaceLocation, signal?: AbortSignal): AsyncIterable<WorkspaceFileWatchFrame>
}

/** The slice of the Client Remote service the IDE needs for stream supervision. */
export interface WorkspaceRemoteService {
  $stream?: <Item>(options: {
    name: string
    open: (signal: AbortSignal) => AsyncIterable<Item>
    ended: (accepted: boolean) => Error
    carrierFailed?: (error: unknown) => void
  }) => AsyncIterable<{ readonly generation: number; readonly value: Item; readonly signal: AbortSignal; accept(): void }> & {
    dispose?: () => Promise<void> | void
  }
}

export interface WorkspaceFileStat {
  readonly absolutePath: string
  readonly version: string
  readonly bytes?: number
}
export interface WorkspaceFileText extends WorkspaceFileStat {
  readonly offset: number
  readonly text: string
  readonly lines: number
  readonly eof: boolean
}
export interface WorkspaceFileBytes extends WorkspaceFileStat {
  readonly offset: number
  readonly data: Uint8Array
  readonly eof: boolean
}
export interface WorkspaceDirectoryEntry {
  readonly name: string
  readonly type: 'file' | 'directory' | 'other'
  readonly size?: number
}
export interface WorkspaceDirectoryListing {
  readonly path: string
  readonly entries: readonly WorkspaceDirectoryEntry[]
  readonly truncated: boolean
}
export type WorkspaceFileChange =
  | { readonly absolutePath: string; readonly version: string }
  | { readonly absolutePath: string; readonly absent: true }
export type WorkspaceFileWatchFrame =
  | { readonly kind: 'ready' }
  | { readonly kind: 'change'; readonly change: WorkspaceFileChange }

/** Result of one bounded write through the workspace-files-write Remote. */
export interface WorkspaceFileWriteResult {
  readonly absolutePath: string
  readonly version: string
  readonly operation: 'create' | 'update'
  readonly bytes: number
}

/** One unsaved editor buffer as cached by the host (mirrors the host's
 *  DirtyBufferEntry). `truncated` means `text` is a clipped prefix, not the
 *  whole buffer. */
export interface DirtyBufferEntry {
  readonly path: string
  readonly text: string
  readonly truncated: boolean
  readonly totalChars: number
  readonly revision: number
  readonly updatedAt: number
}

/** Write intent forwarded to the fs seam's writeText. */
export type WorkspaceFileWriteIntent =
  | { readonly kind: 'createIfAbsent' }
  | { readonly kind: 'replaceIfVersion'; readonly version: string }
  /** Content-based concurrency: `sha256` of the text the buffer started from. */
  | { readonly kind: 'replaceIfUnchanged'; readonly sha256: string }

/** The workspace-files-write Remote face bound under ctx.remote.workspaceFilesWrite. */
export interface WorkspaceFilesWriteRemote {
  write(
    sessionId: SessionId,
    path: string,
    content: string,
    intent: WorkspaceFileWriteIntent | undefined,
    signal?: AbortSignal,
  ): Promise<RemoteResult<WorkspaceFileWriteResult>>
}

/** One workspace grep hit. */
export interface IdeSearchMatch {
  readonly path: string
  readonly lineNumber: number
  readonly line: string
}
export interface IdeSearchResult {
  readonly matches: readonly IdeSearchMatch[]
  readonly truncated: boolean
  readonly totalMatches: number
}
/** Outcome of a workspace replace. */
export interface IdeSearchReplaceResult {
  /** Files actually rewritten. */
  readonly changed: readonly string[]
  /** Total replacements made across those files. */
  readonly replacements: number
  /** Files skipped because they changed since they were read. */
  readonly skipped: readonly IdeSearchSkip[]
}
export interface IdeSearchSkip {
  readonly path: string
  readonly reason: string
}
export interface IdeTerminalOpenResult {
  readonly terminalId: string
  readonly pid: number
}
/** A running code-server instance (Scheme C). */
export interface IdeVscodeInfo {
  /** Full iframe URL opening the workspace. */
  readonly url: string
  readonly port: number
  /** True once the workbench is serving. */
  readonly ready: boolean
}

/** Result of starting a Node debug target (Scheme B). */
export interface IdeDebugOpenResult {
  /** Host-side id, used to terminate the process. */
  readonly targetId: string
  /** The inspector's WebSocket URL — the page connects to it directly. */
  readonly wsUrl: string
  readonly pid?: number
}

export interface IdeTerminalOutputFrame {
  readonly data: string
  readonly exit: boolean
  /** The shell's exit code, present only on the terminal's final frame. */
  readonly exitCode?: number | null
  /** True on the marker frame yielded between the replay log and live
   *  output. The client suppresses onData echo-back during replay so
   *  DCS/CSI query responses in the log never reach the shell as commands. */
  readonly replay?: boolean
}
export type IdeTerminalSignalName = 'SIGINT' | 'SIGTERM' | 'SIGKILL' | 'SIGTSTP' | 'SIGHUP'

/** One entry in the workspace's git status. */
export interface GitStatusEntry {
  /** Workspace-relative path (uses '/' separators). */
  readonly path: string
  /** Renamed-from path when status is 'R'. */
  readonly oldPath?: string
  /** Worktree status code (index x working-tree y, e.g. ' M', 'M ', 'A ', 'D ', 'R '). */
  readonly statusCode: string
  /** Human-friendly change kind for icon/color mapping. */
  readonly kind: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'ignored' | 'conflicted' | 'unmodified'
}

/** Aggregated git status for the workspace. */
export interface GitStatusResult {
  /** True when the cwd is not inside a git repository. */
  readonly notARepo: boolean
  /** Current branch name (HEAD short name), when known. */
  readonly branch: string | undefined
  /** Upstream tracking branch name, when configured. */
  readonly upstream: string | undefined
  /** Commits ahead of upstream. */
  readonly ahead: number
  /** Commits behind upstream. */
  readonly behind: number
  /** Detached HEAD state. */
  readonly detached: boolean
  /** HEAD commit hash (porcelain `# branch.oid`); absent when unborn. */
  readonly headSha?: string
  /** All changed entries (staged + unstaged + untracked), no dups. */
  readonly entries: readonly GitStatusEntry[]
  /** True when there are no changes (clean working tree). */
  readonly clean: boolean
}

/** One local branch summary. */
export interface GitBranch {
  readonly name: string
  readonly current: boolean
  readonly upstream?: string
  readonly ahead?: number
  readonly behind?: number
  readonly lastCommit?: string
  readonly lastCommitDate?: string
}

/** Local branches list. */
export interface GitBranchesResult {
  readonly notARepo: boolean
  readonly branches: readonly GitBranch[]
  /** Remote-tracking branches (origin/main, …), when requested. */
  readonly remoteBranches?: readonly GitRemoteBranch[]
  /** Configured remote names (git remote), when requested. */
  readonly remotes?: readonly string[]
  readonly current: string | undefined
}

/** One remote-tracking branch (refs/remotes, without the remote's HEAD). */
export interface GitRemoteBranch {
  /** Short name including the remote, e.g. 'origin/main'. */
  readonly name: string
  readonly lastCommit?: string
  readonly lastCommitDate?: string
}

/** One decorated reference pointing at a commit (graph pill). */
export interface GitLogRef {
  /** Short display name ('main', 'origin/main', 'v1.0'). */
  readonly name: string
  /** Reference class: local branch / remote-tracking branch / tag. */
  readonly type: 'head' | 'remote' | 'tag'
  /** True for the checked-out branch (or the HEAD itself). */
  readonly current: boolean
}

/** One commit in the source-control graph history. */
export interface GitLogEntry {
  /** Full 40-char commit hash (swimlane node id). */
  readonly hash: string
  /** Abbreviated hash for display. */
  readonly displayId: string
  /** Parent hashes (first parent first). */
  readonly parents: readonly string[]
  readonly author: string
  readonly authorEmail: string
  /** Author date, unix seconds. */
  readonly authorDate: number
  /** Subject line (single line). */
  readonly subject: string
  /** Decorated refs at this commit (branches, remotes, tags). */
  readonly refs: readonly GitLogRef[]
}


/** One entry in a file's Timeline (VS Code Timeline view, git provider). */
export interface GitTimelineEntry {
  /** Full commit hash. */
  readonly hash: string
  /** Abbreviated hash for display. */
  readonly displayId: string
  readonly author: string
  /** Author date, unix seconds. */
  readonly authorDate: number
  /** Commit subject line. */
  readonly subject: string
}

/** Result of the per-file git history used by the Timeline panel. */
export interface GitTimelineResult {
  readonly notARepo: boolean
  /** Commits touching the path, newest first, following renames. */
  readonly entries: readonly GitTimelineEntry[]
}

/** Result of one gitLog page (VS Code SCM Graph history provider). */
export interface GitLogResult {
  readonly notARepo: boolean
  /** Page of commits, newest first (topo-order). */
  readonly commits: readonly GitLogEntry[]
  /** True when more commits exist beyond this page (Load More). */
  readonly hasMore: boolean
  /** HEAD commit hash (undefined when the repo has no commits). */
  readonly head: string | undefined
  /** Current branch short name (undefined when detached). */
  readonly currentBranch: string | undefined
  /** Upstream tracking ref of the current branch, when set. */
  readonly upstream: string | undefined
  readonly detached: boolean
}

/** One file changed by a commit (gitCommitDetails). */
export interface GitCommitFile {
  readonly path: string
  /** Previous path for renames/copies. */
  readonly oldPath?: string
  readonly kind: 'modified' | 'added' | 'deleted' | 'renamed' | 'binary'
  /** Line insertions (undefined for binary files). */
  readonly additions?: number
  /** Line deletions (undefined for binary files). */
  readonly deletions?: number
}

/** Metadata + changed files of one commit (VS Code commit details view). */
export interface GitCommitDetailsResult {
  readonly hash: string
  readonly displayId: string
  readonly author: string
  readonly authorEmail: string
  readonly authorDate: number
  readonly subject: string
  /** Full commit message (subject + body, trimmed). */
  readonly message: string
  readonly parents: readonly string[]
  readonly refs: readonly GitLogRef[]
  readonly files: readonly GitCommitFile[]
}

/** A unified diff for one file path. */
export interface GitDiffResult {
  /** True when the path has no changes (empty diff). */
  readonly empty: boolean
  /** The raw unified diff text (git diff output). */
  readonly diff: string
  /** Old file content (HEAD or empty for added). */
  readonly oldContent: string
  /** New file content (working tree or index). */
  readonly newContent: string
  /** Old path (may differ for renames). */
  readonly oldPath: string
  /** New path. */
  readonly newPath: string
  /** Detected language id for Monaco. */
  readonly language: string
  /** Content type hint. 'text' for plain text (default), 'image' for binary image files,
   *  'binary' for non-image binaries (no content — the client shows a placeholder). */
  readonly contentType?: 'text' | 'image' | 'binary'
  /** For image files, the new content as a base64 data URI (e.g. data:image/png;base64,...). */
  readonly imageBase64?: string
}

/** The ideTools Remote face bound under ctx.remote.ideTools (self-mounted by
 *  this package's client bundle). */
export interface IdeToolsRemote {
  search(
    sessionId: SessionId,
    query: { pattern: string; include?: string; exclude?: string; path?: string; caseSensitive: boolean; regex?: boolean },
    signal?: AbortSignal,
  ): Promise<RemoteResult<IdeSearchResult>>
  /** Replace every match in the workspace (or under one path). */
  searchReplace(
    sessionId: SessionId,
    query: { pattern: string; replacement: string; include?: string; exclude?: string; path?: string; caseSensitive: boolean; regex?: boolean; preserveCase?: boolean },
    signal?: AbortSignal,
  ): Promise<RemoteResult<IdeSearchReplaceResult>>
  /** Stage only the hunks carried by `patch` (git apply --cached). */
  gitStagePatch(sessionId: SessionId, patch: string, signal?: AbortSignal): Promise<RemoteResult<void>>
  /** Un-stage only the hunks carried by `patch` (reverse apply to the index). */
  gitUnstagePatch(sessionId: SessionId, patch: string, signal?: AbortSignal): Promise<RemoteResult<void>>
  /** Start or reuse a code-server for this workspace (Scheme C). */
  vscodeOpen(sessionId: SessionId, spec: { restart?: boolean }, signal?: AbortSignal): Promise<RemoteResult<IdeVscodeInfo>>
  /** Current code-server state, or null when none is running. */
  vscodeStatus(sessionId: SessionId, signal?: AbortSignal): Promise<RemoteResult<IdeVscodeInfo | null>>
  /** Stop the code-server for this Session. */
  vscodeStop(sessionId: SessionId, signal?: AbortSignal): Promise<RemoteResult<void>>
  /** Start a Node process under --inspect-brk (Scheme B debugging). */
  debugOpen(
    sessionId: SessionId,
    spec: { path: string; args?: string[]; cwd?: string; port?: number; breakOnStart?: boolean },
    signal?: AbortSignal,
  ): Promise<RemoteResult<IdeDebugOpenResult>>
  /** Kill a debug target started by debugOpen. */
  debugTerminate(sessionId: SessionId, targetId: string, signal?: AbortSignal): Promise<RemoteResult<void>>
  terminalOpen(
    sessionId: SessionId,
    spec: { cols: number; rows: number; command?: string; cwd?: string },
    signal?: AbortSignal,
  ): Promise<RemoteResult<IdeTerminalOpenResult>>
  terminalWrite(sessionId: SessionId, terminalId: string, data: string, signal?: AbortSignal): Promise<RemoteResult<void>>
  terminalSignal(sessionId: SessionId, terminalId: string, signalName: IdeTerminalSignalName, signal?: AbortSignal): Promise<RemoteResult<void>>
  terminalTerminate(sessionId: SessionId, terminalId: string, signal?: AbortSignal): Promise<RemoteResult<void>>
  terminalResize(sessionId: SessionId, terminalId: string, cols: number, rows: number, signal?: AbortSignal): Promise<RemoteResult<void>>
  terminalOutput(sessionId: SessionId, terminalId: string, signal?: AbortSignal): AsyncIterable<IdeTerminalOutputFrame>
  /** Snapshot the workspace's git status (branch, ahead/behind, changed files). */
  gitStatus(sessionId: SessionId, signal?: AbortSignal): Promise<RemoteResult<GitStatusResult>>
  /** List local branches with ahead/behind and last-commit metadata. */
  gitBranches(sessionId: SessionId, signal?: AbortSignal): Promise<RemoteResult<GitBranchesResult>>
  /** One page of the SCM graph history (VS Code Source Control Graph).
   *  scope 'current' walks HEAD, 'all' every ref, 'branch' one named ref. */
  gitLog(sessionId: SessionId, options: { limit?: number; skip?: number; scope?: 'current' | 'all' | 'branch'; ref?: string }, signal?: AbortSignal): Promise<RemoteResult<GitLogResult>>
  /** Per-file commit history for the Explorer's Timeline panel
   *  (VS Code Timeline view, git provider). */
  gitTimeline(sessionId: SessionId, path: string, options: { limit?: number; skip?: number }, signal?: AbortSignal): Promise<RemoteResult<GitTimelineResult>>
  /** One commit's metadata + changed files (graph commit details). */
  gitCommitDetails(sessionId: SessionId, sha: string, signal?: AbortSignal): Promise<RemoteResult<GitCommitDetailsResult>>
  /** Old/new content + patch of ONE file inside one commit. */
  gitCommitFileDiff(sessionId: SessionId, sha: string, path: string, oldPath?: string, signal?: AbortSignal): Promise<RemoteResult<GitDiffResult>>
  /** Check out a branch, a remote branch (creating the local tracking branch
   *  via localName), or a detached commit (detach: true). */
  gitCheckout(sessionId: SessionId, spec: { ref: string; localName?: string; detach?: boolean }, signal?: AbortSignal): Promise<RemoteResult<void>>
  /** Create a branch at HEAD (or an explicit revision), optionally checking it out. */
  gitCreateBranch(sessionId: SessionId, name: string, revision?: string, checkout?: boolean, signal?: AbortSignal): Promise<RemoteResult<void>>
  /** Delete a LOCAL branch (-d, or -D when force). */
  gitDeleteBranch(sessionId: SessionId, name: string, force?: boolean, signal?: AbortSignal): Promise<RemoteResult<void>>
  /** Fetch remotes with prune (prefers 'origin', falls back to --all). */
  gitFetch(sessionId: SessionId, signal?: AbortSignal): Promise<RemoteResult<void>>
  /** Fetch a unified diff (and old/new content) for one path. */
  gitDiff(sessionId: SessionId, path: string, kind: 'unstaged' | 'staged' | 'head', signal?: AbortSignal): Promise<RemoteResult<GitDiffResult>>
  /** Stage all changes (git add -A) and commit with a message. Options map
   *  the commit split-button dropdown (VS Code SCM parity): amend rewrites
   *  the last commit (an empty message keeps the previous one), signoff adds
   *  a Signed-off-by trailer, push runs git push, sync runs git pull + push. */
  gitCommit(sessionId: SessionId, message: string, options: { amend?: boolean; signoff?: boolean; push?: boolean; sync?: boolean; autoStage?: boolean }, signal?: AbortSignal): Promise<RemoteResult<{ committed: boolean; hash?: string; pushed?: boolean }>>
  /** Stage all changes (git add -A). */
  gitStageAll(sessionId: SessionId, signal?: AbortSignal): Promise<RemoteResult<void>>
  /** Stage one path (git add -- path). */
  gitStage(sessionId: SessionId, path: string, signal?: AbortSignal): Promise<RemoteResult<void>>
  /** Unstage one path (VS Code "Unstage Changes"): git reset HEAD -- path. */
  gitUnstage(sessionId: SessionId, path: string, signal?: AbortSignal): Promise<RemoteResult<void>>
  /** Unstage everything (the staged group's "−" action): git reset HEAD. */
  gitUnstageAll(sessionId: SessionId, signal?: AbortSignal): Promise<RemoteResult<void>>
  /** Discard ALL uncommitted changes (destructive; the UI confirms first):
   *  git reset --hard HEAD + git clean -fd. */
  gitDiscardAll(sessionId: SessionId, signal?: AbortSignal): Promise<RemoteResult<void>>
  /** Discard one entry's uncommitted changes (index + working tree back to HEAD;
   *  untracked files are deleted, staged adds are unstaged and removed). */
  gitDiscard(sessionId: SessionId, entry: { path: string; oldPath?: string; kind: GitStatusEntry['kind'] }, signal?: AbortSignal): Promise<RemoteResult<void>>
  /** VS Code SCM action button: 'sync' = git pull + git push on the clean
   *  tree; 'publish' = git push -u origin <branch> for a branch without an
   *  upstream. */
  gitSync(sessionId: SessionId, action: 'sync' | 'publish' | 'pull' | 'push', signal?: AbortSignal): Promise<RemoteResult<{ pushed: boolean }>>
  /** Generate a Conventional Commits message from the current diff via the configured LLM. */
  gitGenerateCommitMessage(sessionId: SessionId, signal?: AbortSignal): Promise<RemoteResult<{ message: string }>>
  /** Rename one workspace entry within its directory (Explorer context menu).
   *  Paths are workspace-relative; the host refuses anything escaping the
   *  workspace root and refuses an existing target. */
  fileRename(sessionId: SessionId, path: string, newName: string, signal?: AbortSignal): Promise<RemoteResult<void>>
  /** Delete one file (or a directory recursively) from the workspace.
   *  Same workspace-root confinement; an already-gone path is a success. */
  fileDelete(sessionId: SessionId, path: string, kind: 'file' | 'directory', signal?: AbortSignal): Promise<RemoteResult<void>>
  /** Create one new workspace entry (file with empty content, or directory).
   *  Missing parents are created; an existing target is refused. */
  fileCreate(sessionId: SessionId, path: string, kind: 'file' | 'directory', signal?: AbortSignal): Promise<RemoteResult<void>>
  /** Move (or rename across directories) one workspace entry into a target
   *  directory — Explorer drag & drop. Refuses targets escaping the workspace,
   *  a move into itself/its own subtree, and an existing target. */
  fileMove(sessionId: SessionId, path: string, targetDir: string, opts?: { newName?: string }, signal?: AbortSignal): Promise<RemoteResult<void>>
  /** Copy one file OR directory tree into a target directory (recursive).
   *  An existing target is refused unless opts.newName is set. */
  fileCopy(sessionId: SessionId, path: string, targetDir: string, opts?: { newName?: string }, signal?: AbortSignal): Promise<RemoteResult<void>>
  /** Write one file's whole content through the host fs seam (bounded write
   *  with an optimistic version guard). Backs the editor save and the diff
   *  panel's edit-save; the workspaceFilesWrite face below adapts onto it. */
  writeFile(
    sessionId: SessionId,
    path: string,
    content: string,
    intent: WorkspaceFileWriteIntent | undefined,
    signal?: AbortSignal,
  ): Promise<RemoteResult<WorkspaceFileWriteResult>>
  /** Write one file from BASE64 bytes (binary upload). Text-based writeFile
   *  forced callers through File.text(), which lossily UTF-8-decoded the blob
   *  and corrupted every non-text upload. */
  writeFileBytes(
    sessionId: SessionId,
    path: string,
    base64: string,
    intent: WorkspaceFileWriteIntent | undefined,
    signal?: AbortSignal,
  ): Promise<RemoteResult<WorkspaceFileWriteResult>>
  /** Push the editor's CURRENT unsaved buffers so the agent can see work that
   *  has not been written to disk yet. Replaces this session's set wholesale. */
  pushDirtyBuffers(
    sessionId: SessionId,
    buffers: ReadonlyArray<{ path: string; text: string }>,
    signal?: AbortSignal,
  ): Promise<RemoteResult<{ accepted: number }>>
  /** Ask the host's model for an inline (FIM) completion at the cursor. The
   *  host windows the two sides and sanitizes the answer; an empty `text`
   *  means "nothing to suggest", which is not an error. */
  completeInline(
    sessionId: SessionId,
    params: { path: string; before: string; after: string; language?: string },
    signal?: AbortSignal,
  ): Promise<RemoteResult<{ text: string; model: string }>>
  /** Read unsaved buffers: pass a path for one file, or nothing for all. */
  dirtyBuffers(
    sessionId: SessionId,
    path: string | undefined,
    signal?: AbortSignal,
  ): Promise<RemoteResult<{ entries: ReadonlyArray<DirtyBufferEntry> }>>
  /** Reveal one workspace entry in the OS file manager (VS Code parity:
   *  Reveal in Finder / Reveal in File Explorer / Open Containing Folder).
   *  Pass '' to reveal the workspace root itself. */
  fileReveal(sessionId: SessionId, path: string, signal?: AbortSignal): Promise<RemoteResult<void>>
  /** The host OS family ('darwin' | 'win32' | 'linux' | ...), for platform-
   *  specific UI labels. */
  hostPlatform(sessionId: SessionId, signal?: AbortSignal): Promise<RemoteResult<string>>
}

/** Props injected into the IdeView by the conversation.view slot registration. */
export interface IdeViewInjected {
  /** Current Session identity whose workspace root the IDE reads. */
  sessionId: SessionId
  /** Current Session workspace root absolute path, when known. */
  cwd: string | undefined
  /** Non-local execution host id selected for this Session (DSH 0.4+
   *  `workingDirectoryHost` projection); undefined = local filesystem. Passed
   *  as WorkspaceLocation.hostId so workspaceFiles RPCs target the right host. */
  execHostId?: string
  /** Workspace-files Remote face, already bound to the session. */
  workspaceFiles: WorkspaceFilesRemote
  /** The Remote service itself, used to wrap the workspaceFiles.changes
   *  RemoteStreamHandle in the official `$stream` reconnect supervisor on
   *  DSH 0.4+. Optional so older hosts / standalone tests keep working. */
  remote?: WorkspaceRemoteService
  /** Workspace-files-write Remote face (bounded writes). Built by this
   *  package's own client bundle as a thin adapter over the ideTools
   *  namespace's writeFile (see ./index.ts) — the standalone package that used
   *  to provide it was never published. Same method shape and error codes as
   *  before, so the editor and the diff panel are unchanged. */
  workspaceFilesWrite: WorkspaceFilesWriteRemote
  /** ideTools Remote face (workspace grep + interactive terminals), mounted by
   *  this package's own client bundle. Delivered as a lazy getter: the slot's
   *  inject factory runs while the browser boot is still settling, and reading
   *  a namespace that is not yet mounted THROWS and poisons the whole
   *  conversation.view slot — the getter defers the read to component render,
   *  safely after boot. */
  ideTools: () => IdeToolsRemote
  /** Locale-bound translate from ctx.locale.bind; the view keeps a fallback. */
  t?: (key: string, params?: Record<string, string | number>) => string
  /** Current AI model identifier, when known (shown in the status bar). */
  model?: string
  /** True while this tab is the active tab of a VISIBLE pane
   *  (useTabInfo().tab.visible). DSH hides an inactive tab's body instead of
   *  unmounting it, so this is the only signal that the IDE just became
   *  visible again — the terminal needs it to re-take keyboard focus. Undefined
   *  when the host exposes no tabInfo hook. */
  tabVisible?: boolean
}

/** Loose client context shaped by the boot kernel from the `inject` array. */
export interface IdeClientContext {
  effect(fn: () => unknown, name?: string): () => void
  slots: {
    inject<T>(name: string, register: () => T): T
    register(options: unknown, component: (props: unknown) => ReactNode): unknown
  }
  sessions: {
    list: {
      getSnapshot(): {
        byId: Record<string, { cwd?: string } | undefined>
        current: string | undefined
      }
    }
    /** DSH 0.4+: the held Session binding (undefined when not retained). Used
     *  to read the workingDirectoryHost projection for remote exec-host
     *  WorkspaceLocation.hostId. */
    binding?(sessionId: string): {
      readonly session?: {
        projections?: { faceOf(key: string): { getSnapshot(): unknown } }
      }
    } | undefined
  }
  locale: {
    register(ns: string, dict: { zh: Record<string, string>; en: Record<string, string> }): () => void
    bind(ns: string): (key: string, params?: Record<string, string | number>) => string
  }
  remote: {
    workspaceFiles: WorkspaceFilesRemote
    $mount(artifact: unknown): Promise<() => void>
    $stream?: WorkspaceRemoteService['$stream']
  }
  /** DSH right-sidebar tab type registry (from @deepseek-ai/dsh-client-ui-sidebar-right). */
  sidebarRightTabs?: {
    register(options: {
      id: string
      kind: string
      priority?: string
      patterns?: string[]
      canOpen?: (address: string) => boolean
      keepMounted?: boolean
      title?: (address?: string) => string
      guide?: { order: number; title: () => string; description: () => string; icon?: (props: { size?: number; className?: string }) => ReactNode }[]
    }): () => void
  }
  /** DSH right-sidebar controller (expand/collapse). */
  sidebarRight?: {
    isExpanded?: () => boolean
    toggleExpanded?: () => void
  }
}
