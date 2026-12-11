export const systemLinks=new Set(['','/','/profile','/friends','/messages','/achievements']);
export const systemLink=value=>systemLinks.has(value)&&value||undefined;
