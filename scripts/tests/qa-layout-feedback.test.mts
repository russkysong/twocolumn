import assert from 'node:assert/strict'
import test from 'node:test'
import { paragraphIndentation, splitArticleParagraph, translatedArticleBody, translatedArticleHeading } from '../../src/indentation.ts'
import type { SourceBlock } from '../../src/document-extract.ts'

test('top-level number starts flush; no source indentation accumulates beyond one step',()=>{
 const numbered:SourceBlock={kind:'paragraph',text:'Payment',marker:'1.',indent:3,paragraphIndent:{left:1440,hanging:360}}
 assert.deepEqual(paragraphIndentation(numbered),{left:180,hanging:180})
 const nested=paragraphIndentation({kind:'paragraph',text:'Nested',marker:'(a)',indent:7})!
 assert.equal(nested.left,360)
 assert.equal(nested.hanging,180)
 const custom=paragraphIndentation({kind:'paragraph',text:'Custom',paragraphIndent:{left:300,firstLine:240}})!
 assert.ok((custom.left??0)+(custom.firstLine??0)<=360)
 assert.equal(paragraphIndentation(numbered,'none'),undefined)
 assert.equal(numbered.paragraphIndent?.left,1440)
})

test('localized article labels retain the same numeral and heading kind', async () => {
  const { translatedArticleHeading } = await import('../../src/indentation.ts')
  assert.equal(translatedArticleHeading('第 十二 条', 'ru'), 'Статья 12')
  assert.equal(translatedArticleHeading('第２章', 'en'), 'Chapter 2')
  assert.equal(translatedArticleHeading('第３節', 'kr'), '제3절')
  assert.equal(translatedArticleHeading('제４조', 'jp'), '第4条')
})

test('an article heading glued to its title in parentheses is still localized in the target column', ()=>{
 // Korean and Japanese statute form: 제5조(제목) / 第1条（目的）, no space before the title.
 for(const [text,heading,body] of [['제5조(기술자료의 반환) 원사업자는 반환한다.','제5조','(기술자료의 반환) 원사업자는 반환한다.'],['第1条（目的）本契約は有効である。','第1条','（目的）本契約は有効である。']] as const){
  const article=splitArticleParagraph({kind:'paragraph',text})
  assert.equal(article?.heading.text,heading)
  assert.equal(article?.body.text,body)
 }
 // An in-sentence reference still stays one paragraph.
 assert.equal(splitArticleParagraph({kind:'paragraph',text:'제12조에 따라 신고한다.'}),undefined)
 const article=splitArticleParagraph({kind:'paragraph',text:'제5조(반환) 원사업자는 반환한다.'})!
 assert.equal(translatedArticleHeading(article.heading.text,'en'),'Article 5')
 assert.equal(translatedArticleBody(article,'제5조 (Return) The contractor returns it.'),'(Return) The contractor returns it.')
})

test('sub-article headings (제12조의3, 第3条の2) are split and localized with their branch number', ()=>{
 for(const [text,heading,body] of [['제12조의3(기술자료의 보호) 원사업자는 보호한다.','제12조의3','(기술자료의 보호) 원사업자는 보호한다.'],['제 12 조의 3 (기술자료) 본문','제 12 조의 3','(기술자료) 본문'],['第3条の2（再委託）乙は委託できる。','第3条の2','（再委託）乙は委託できる。']] as const){
  const article=splitArticleParagraph({kind:'paragraph',text})
  assert.equal(article?.heading.text,heading,text)
  assert.equal(article?.body.text,body,text)
 }
 assert.equal(translatedArticleHeading('제12조의3','en'),'Article 12-3')
 assert.equal(translatedArticleHeading('제 12 조의 3','ru'),'Статья 12-3')
 assert.equal(translatedArticleHeading('제12조의3','jp'),'第12条の3')
 assert.equal(translatedArticleHeading('第三条の二','en'),'Article 3-2')
 assert.equal(translatedArticleHeading('第3条の2','kr'),'제3조의2')
 assert.equal(translatedArticleHeading('제12조의3','kr'),'제12조의3')
 // References stay inside their sentence.
 for(const text of ['제12조의3에 따라 신고한다.','제12조의 규정에 따라','第3条の2に規定する']) assert.equal(splitArticleParagraph({kind:'paragraph',text}),undefined,text)
 // Plain headings are unchanged.
 assert.equal(translatedArticleHeading('제5조','en'),'Article 5')
 assert.equal(translatedArticleHeading('第十二条','en'),'Article 12')
 assert.equal(translatedArticleHeading('第2章','ru'),'Глава 2')
})
