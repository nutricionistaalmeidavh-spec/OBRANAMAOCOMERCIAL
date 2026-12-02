import { useId, useState } from 'react'
import './help-tip.css'

export default function HelpTip({ label, text }: { label: string; text: string }) {
  const id = useId()
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const visible = (hovered || focused) && !dismissed

  return <span className="help-tip"
    onPointerEnter={event=>{if(event.pointerType==='mouse'){setHovered(true);setDismissed(false)}}}
    onPointerLeave={()=>setHovered(false)}>
    <button type="button" className="help-tip-trigger" aria-label={label} aria-describedby={id} data-help-open={visible?true:undefined}
      onFocus={()=>{setFocused(true);setDismissed(false)}}
      onBlur={()=>setFocused(false)}
      onClick={event=>{event.stopPropagation();setFocused(true);setDismissed(false)}}
      onKeyDown={event=>{if(event.key==='Escape'&&visible){event.stopPropagation();setDismissed(true)}}}><span className="help-tip-icon" aria-hidden="true">?</span></button>
    <span id={id} role="tooltip" className="help-tip-panel" hidden={!visible}>{text}</span>
  </span>
}
