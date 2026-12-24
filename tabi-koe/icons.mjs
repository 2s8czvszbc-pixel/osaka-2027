const lines={
save:'M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3M12 3v12m-5-5 5 5 5-5',
right:'M9 5l7 7-7 7',
clock:'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2',
tune:'M3 7h4m6 0h8M3 17h8m6 0h4M13 7a3 3 0 1 0-6 0 3 3 0 0 0 6 0m4 10a3 3 0 1 0-6 0 3 3 0 0 0 6 0',
pen:'M4 16 16.4 3.6a2.83 2.83 0 0 1 4 4L8 20l-5 1 1-5zm10-10 4 4',
copy:'M8 10a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2V10zm8-6a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v10a1 1 0 0 0 1 1',
volume:'M11 4 6 9H2v6h4l5 5zM15 8a5 5 0 0 1 0 8M18 5a9 9 0 0 1 0 14',
expand:'M8 4H4v4m12-4h4v4M4 16v4h4m8 0h4v-4',
mic:'M8.5 6a3.5 3.5 0 1 1 7 0v6a3.5 3.5 0 1 1-7 0zm-4 5v1a7.5 7.5 0 1 0 15 0v-1M12 19.5v2',
type:'M2 6a1 1 0 0 1 1-1h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1zM6 9h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M6 12h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M8 15.5h8',
shield:'M12 2 4 5v6q0 7 8 11 8-4 8-11V5zM9 12l2 2 4-5',
star:'m12 2 3 6.4 7 .95-5 4.94L18.2 21 12 17.8 5.8 21 7 14.29 2 9.35l7-.95Z',
search:'M18 10.5a7.5 7.5 0 1 0-15 0 7.5 7.5 0 1 0 15 0zm-2 5.5 5 5',
x:'m6 6 12 12M6 18 18 6',
down:'m6 9 6 6 6-6',
rotate:'M3 11a9 9 0 1 1 3 7M3 5v6h6M9 9h6v7H9z',
slow:'M3 15h13a6.5 6.5 0 1 0-13 0Zm0 0-2-1m4 1v3m9-3v3m3-6c0-5 6-5 6-1q0 4-6 4m3-4h.1',
stop:'M5 5h14v14H5z',
交通:'M5 6q0-3 3-3h8q3 0 3 3v10q0 2-2 2H7q-2 0-2-2zm0 5h14M5 6h14M9 14.5h.1m5.9 0h.1M8 18l-3 3m11-3 3 3',
住宿:'M5 6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v5M4 19v-2m16 2v-2M2 17v-4q0-2 2-2h16q2 0 2 2v4zM7 11V8h4v3m2 0V8h4v3',
食飯:'M2 11h20q-1 8-10 8T2 11ZM9 21h6M5 8l15-6M9 8l12-2',
購物:'M4 8h16l1 13H3L4 8zm4 2V6a4 4 0 1 1 8 0v4',
日常:'M21 11a9 8 0 0 1-9 8q-2 0-4-.8l-5 2 1.2-5A9 8 0 1 1 21 11ZM8 11h.1m3.9 0h.1m3.9 0h.1',
求助:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 8v8m-4-4h8'
};
export function icon(name,extra=''){
 const el=document.createElement('i');el.dataset.icon=name;el.className=extra;el.setAttribute('aria-hidden','true');
 el.innerHTML='<svg viewBox="0 0 24 24" fill="'+(name==='stop'?'currentColor':'none')+'" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.8"><path d="'+lines[name]+'"/></svg>';return el;
}
document.querySelectorAll('i[data-icon]').forEach(i=>i.replaceWith(icon(i.dataset.icon)));
