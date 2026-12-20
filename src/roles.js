// Use Vineflower's per-symbol positions, so identical slot names in other
// methods cannot supply evidence for this declaration.
export function inferRole(text,refs){
  const declaration=refs.find(ref=>ref.decl)
  const before=text.slice(Math.max(0,declaration.start-120),declaration.start)
  const init=text.slice(declaration.start+declaration.len,declaration.start+declaration.len+100)
  if(/\bstatic\s+void\s+main\(String\[\]\s+$/.test(before))
    return ['args','Java main entry point']
  if(/\bfor\s*\(\s*\w+\s+$/.test(before)&&/^\s*=\s*0\s*;/.test(init))
    return ['index','Zero-based loop counter']
  const uses=refs.filter(r=>!r.decl).map(({start,len})=>({
    left:text.slice(Math.max(0,start-120),start),
    right:text.slice(start+len,start+len+220)
  }))
  const has=(left,right)=>uses.some(u=>left.test(u.left)&&right.test(u.right))
  if(has(/\breturn\s+$/,/^;/)&&has(/$/, /^\.add\(\s*"/))
    return ['messages','Returned collection of text messages']
  if(has(/if\s*\(\s*$/, /^\s*\)\s*\{[^{}]{0,140}\.add\("([^"]{1,40})"\)/)){
    const labels=uses.filter(u=>/if\s*\(\s*$/.test(u.left))
      .map(u=>u.right.match(/^\s*\)\s*\{[^{}]{0,140}\.add\("([A-Za-z]+(?: [A-Za-z]+){0,3})"\)/)?.[1]).filter(Boolean)
    if(new Set(labels).size===1){
      const suffix=labels[0].split(' ').map(w=>w[0].toUpperCase()+w.slice(1).toLowerCase()).join('')
      return ['is'+suffix,'Condition for the message “'+labels[0]+'”']
    }
  }
  if(/\blong\s+$/.test(before)){
    const deadline=uses.find(u=>/^\s*>=?\s*this\.(\w+)/.test(u.right))
    const field=deadline?.right.match(/^\s*>=?\s*this\.(\w+)/)?.[1]
    if(field&&uses.some(u=>u.left.endsWith('this.'+field+' = ')&&/^\s*\+\s*\d+L/.test(u.right)))
      return ['currentTime','Compared with a deadline and used to schedule the next one']
  }
  if(has(/$/, /^\.\w+\s*=\s*Math\.max\(0,\s*\w+\s*-/))
    return ['target','Receives a reduced, zero-clamped value']
  if(has(/Math\.max\(0,\s*$/, /^\s*-\s*\w+\)/)){
    if(has(/"damage:\s*"\s*\+\s*\(\s*$/i,/^\s*-/))
      return ['previousHealth','Value before subtraction in a damage report']
    return ['previousValue','Starting value before a clamped subtraction']
  }
  const subtraction=uses.find(u=>/Math\.max\(0,\s*\w+\s*-\s*$/.test(u.left)&&/^\s*\)/.test(u.right))
  if(subtraction){
    const previous=subtraction.left.match(/Math\.max\(0,\s*(\w+)\s*-\s*$/)[1]
    const report=subtraction.right.match(/^[^{}]*?"damage:\s*"\s*\+\s*\(\s*(\w+)\s*-/i)
    if(report?.[1]===previous)return ['damage','Subtracted amount linked to a damage report']
    return ['reduction','Subtracted amount with a lower bound of zero']
  }
  if(has(/this\.\w+\s*=\s*Math\.max\(0,\s*$/, /^\s*\)/))
    return ['initialValue','Input clamped to zero before field assignment']
}
