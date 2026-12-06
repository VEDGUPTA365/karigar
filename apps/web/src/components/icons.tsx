export function Arrow({diagonal=false}:{diagonal?:boolean}) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
    {diagonal?<path d="M6 18 18 6M7 6h11v11"/>:<path d="M4 12h15m-6-6 6 6-6 6"/>}
  </svg>;
}
export function SearchIcon() {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="10.5" cy="10.5" r="5.75"/><path d="m15 15 5 5"/></svg>;
}
export function Mark() {
  return <svg aria-hidden="true" width="35" height="35" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.8">
    {Array.from({length:12},(_,i)=><path key={i} transform={'rotate('+i*30+' 24 24)'} d="M24 4 Q30 12 24 19 Q18 12 24 4Z"/>)}<circle cx="24" cy="24" r="4"/>
  </svg>;
}
