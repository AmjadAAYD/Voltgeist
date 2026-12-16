import ts from 'typescript'
import fs from 'node:fs'
const {isJsxText,isStringLiteral,isJsxAttribute,isPropertyAssignment,isJsxExpression,isConditionalExpression}=ts
const attrs=/^(?:kicker|label|title|subtitle|desc|description|hint|placeholder|aria-label|alt|cta|extra|caption|heading|eyebrow|tooltip|message|emptyText|help|customLabel|info|text|body|detail|summary|actionLabel|confirmLabel|cancelLabel|footer|note|reason|sub|tip|prompt|warning|detailText)$/
export function scan(file,source,collect){
 const tree=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
 function ui(n){
  const p=n.parent
  if(ts.isCallExpression(p)&&/^(say|uiText|report|log)$/.test(p.expression.getText(tree))&&p.arguments[0]===n)return true
  if(/PlayLearn|SmartDiagnosisWizard/.test(file)){
   if(ts.isArrayLiteralExpression(p)&&ts.isVariableDeclaration(p.parent)&&/^(goals|help|issues)$/.test(p.parent.name.getText(tree)))return true
   if(ts.isVariableDeclaration(p)&&["instructions","status"].includes(p.name.getText(tree)))return true
   if(ts.isBinaryExpression(p)&&p.left.getText(tree)==="status")return true
  }
  if(isJsxAttribute(p)&&p.name.getText(tree)==="name"&&p.parent.parent.tagName.getText(tree)==="Track")return true
  if(isJsxAttribute(p)||isPropertyAssignment(p))return attrs.test(p.name.getText(tree))
  if(isJsxExpression(p))return !isJsxAttribute(p.parent)||attrs.test(p.parent.name.getText(tree))
  if(ts.isParenthesizedExpression(p))return ui(p)
  if(isConditionalExpression(p)&&p.condition!==n||ts.isBinaryExpression(p)&&p.right===n&&[ts.SyntaxKind.BarBarToken,ts.SyntaxKind.AmpersandAmpersandToken,ts.SyntaxKind.QuestionQuestionToken].includes(p.operatorToken.kind))return ui(p)
  if(ts.isArrayLiteralExpression(p))return p.parent.getText(tree).includes('.map(')&&p.elements.every(e=>isStringLiteral(e))
  if(ts.isReturnStatement(p))return /[A-Z].* /.test(n.text)
  if(ts.isCallExpression(p))return /^(?:setStatusNote|setNotice|setErrorMessage|setExportNote|setWarning|setResultMessage|setProgressText|setNote|setInfo|setToastMessage|setBanner|setSuccess|setBusyMessage|setDiagLog|setScanStatus|setApplyMessage|alert|confirm|prompt|setStatus|setToast|setError|setMessage|notify|setFeedback|setApplyFeedback|toast|window.confirm|window.alert)$/.test(p.expression.getText(tree))
  return false
 }
 function visit(n){
  if(ts.isTemplateExpression(n)&&ui(n)){
   for(const piece of [n.head,...n.templateSpans.map(p=>p.literal)]){
    const value=piece.text.trim()
    if(/[a-zA-Z]{3}/.test(value)&&!/[{}<>\/\\]/.test(value))collect(value,piece,tree)
   }
  }
  if(isJsxText(n)||((isStringLiteral(n)||ts.isNoSubstitutionTemplateLiteral(n))&&ui(n))){
   const v=n.text.replace(/&amp;/g,'&').replace(/&apos;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g,' ').trim()
   if(!/&[a-z]+;/.test(v)&&/[A-Za-z]{2}/.test(v)&&!/^([A-Z0-9]{1,5}|https?:|#[a-f0-9]+$|[\w.-]+@\S+|.*\.(png|webp|svg)$)/.test(v.replace(/^[A-Z0-9]{1,5}(?=.)/,'x'))&&!/^[A-Z0-9]{1,5}$/.test(v)&&!/[\u3000-\u9fff\u0600-\u06ff]/.test(v))collect(v,n,tree)
  }
  ts.forEachChild(n,visit)
 }
 visit(tree)
}
