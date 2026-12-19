// Shared by the home server and fictional walkthrough. Lessons can inform a
// recommendation only. No document, model output or older suggestion is a lesson.
export const normal = text => String(text || '').normalize('NFKD').replace(/\p{M}/gu,'')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();

export function recall(rows, name, content) {
  const text=' '+normal(name)+' '+normal(content)+' ';
  const choices=new Map();
  for (const row of rows) {
    const phrase=normal(row.phrase);
    if (row.state!=='filed'||!row.approved||!phrase||!row.shelf||!row.note) continue;
    if (!text.includes(' '+phrase+' ')) continue;
    const previous=choices.get(row.shelf);
    if (!previous || previous.at<row.history.at(-1).at) {
      choices.set(row.shelf,{title:row.title,phrase:row.phrase,note:row.note,at:row.history.at(-1).at});
    }
  }
  if (!choices.size) return;
  if (choices.size>1) return {reason:'Your previous decisions point to different departments. Please choose.',conflict:true};
  const [[suggested,lesson]]=choices;
  return {suggested,lesson,reason:'You previously filed “'+lesson.title+'” in '+suggested+' for the phrase “'+lesson.phrase+'”.'};
}

export function decision(row, fields, who) {
  const previous=row.shelf||row.suggested;
  return {
    action:row.state==='filed'?'Updated filing':'Approved filing',who,at:new Date().toISOString(),
    previousTitle:row.title,previous,proposal:row.proposedTitle,previousReason:row.reason,
    title:fields.title,shelf:fields.shelf,note:fields.note,aliases:fields.aliases,phrase:fields.phrase,
  };
}
