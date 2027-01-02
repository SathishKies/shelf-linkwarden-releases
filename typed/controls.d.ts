// Shared control IDs in the board, popup and connection form.
type ControlID={
  form:'search'|'moveForm'|'folderForm'|'nameForm'|'editForm'|'bookmarkForm'|'form'
  input:'query'|'tagFilter'|'newName'|'tags'|'collectionName'|'iconFilter'|'folderName'|'editName'|'editURL'|'editTags'|'bookmarkURL'|'bookmarkTitle'|'bookmarkName'|'bookmarkTags'|'base'|'username'|'password'|'code'|'token'|'remember'
  button:'addBookmark'|'helpButton'|'refresh'|'settings'|'closeAccount'|'connect'|'showLibrary'|'showCenter'|'showTabs'|'allCollections'|'stars'|'recent'|'duplicates'|'showTags'|'tagMore'|'railAdd'|'serverInfo'|'shade'|'toggleLibrary'|'home'|'editCurrent'|'open'|'density'|'spacious'|'listView'|'columns'|'extras'|'addFolder'|'selectMode'|'expand'|'collapse'|'pickAll'|'bulkMove'|'finish'|'globalSearch'|'inside'|'more'|'toggleTabs'|'session'|'save'|'cardTags'|'pick'|'edit'|'move'|'moveCancel'|'resetIcon'|'moreIcons'|'folderCancel'|'folderSave'|'nameCancel'|'nameSubmit'|'cancel'|'apply'|'bookmarkCancel'|'bookmarkSubmit'|'board'|'sidebar'|'change'|'clear'|'credentials'|'access'|'reveal'|'show'|'submit'
  dialog:'accountPanel'|'tagsDialog'|'moving'|'folderEditor'|'naming'|'editor'|'bookmarkDialog'
  iframe:'accountFrame'
  select:'sortGroups'|'windowChoice'|'dest'|'bulkDest'|'iconWeight'|'editDest'|'bookmarkDest'
  textarea:'collectionDescription'|'editDescription'
  fieldset:'fields'
}
type Control<T extends string>={
  [K in keyof ControlID]:T extends ControlID[K]?HTMLElementTagNameMap[K]:never
}[keyof ControlID]
type Lookup=<T extends string>(id:T)=>[Control<T>] extends [never]?HTMLElement:Control<T>
interface HTMLSelectElement {sync?:()=>void}
declare module '*/icons/common.js' { const pack:Record<string,string>; export default pack }
declare module '*/icons/regular.js' { const pack:Record<string,string>; export default pack }
declare module '*/icons/bold.js' { const pack:Record<string,string>; export default pack }
declare module '*/icons/light.js' { const pack:Record<string,string>; export default pack }
declare module '*/icons/thin.js' { const pack:Record<string,string>; export default pack }
declare module '*/icons/fill.js' { const pack:Record<string,string>; export default pack }
declare module '*/icons/duotone.js' { const pack:Record<string,string>; export default pack }
declare module '*/icons/shapes.js' { const pack:Record<string,string>; export default pack }
declare module '*/icons/names.js' { const pack:string[]; export default pack }
