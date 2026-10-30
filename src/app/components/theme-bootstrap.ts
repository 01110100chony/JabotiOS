// Constant source only: runs before first paint, without session/tenant data.
export const themeBootstrap = `(()=>{let p="system";try{const v=localStorage.getItem("jabotios:appearance");if(v==="light"||v==="dark")p=v}catch{}const d=document.documentElement;d.dataset.appearance=p;d.dataset.theme=p==="system"?(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):p})()`;
