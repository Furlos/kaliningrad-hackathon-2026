import {test,expect} from '@playwright/test';
test('guest database history survives reload, registration preserves workspace, login and demo isolation',async({page,browser},info)=>{
 await page.goto('/app');
 await expect(page.getByRole('heading',{name:'Рабочая область закупки'})).toBeVisible();
 const mobile=page.getByRole('button',{name:'Открыть помощника'});
 if(await mobile.isVisible())await mobile.click();
 await page.getByRole('textbox',{name:'Сообщение для помощника'}).fill('750 г сливочного масла 82,5%');
 await page.getByRole('button',{name:/Отправить/}).click();
 await expect(page.getByText('920 ₽',{exact:true}).first()).toBeVisible();
 await expect(page.getByText('Сохранено в базе',{exact:true}).first()).toBeAttached();
 await expect.poll(async()=>{const r=await page.request.get('/api/v1/account/session');return (await r.json()).workspace?.history?.length??0;}).toBeGreaterThan(0);
 await page.reload();await expect(page.getByText('920 ₽',{exact:true}).first()).toBeVisible();
 const openMenu=async()=>{const menu=page.getByRole('button',{name:'Открыть меню'});if(await menu.isVisible())await menu.click();};
 await openMenu();await page.getByRole('button',{name:'Личный кабинет'}).click();
 const dialog=page.getByRole('dialog',{name:'Личный кабинет'});
 await dialog.getByRole('button',{name:'Регистрация',exact:true}).click();
 const username='qa_'+Date.now()+'_'+info.workerIndex;
 await dialog.getByLabel('Логин').fill(username);await dialog.getByLabel('Пароль').fill('qa-password-123');
 await dialog.getByRole('button',{name:'Создать аккаунт'}).click();
 await expect(dialog.getByText(username,{exact:true})).toBeVisible();
 await dialog.getByRole('button',{name:'Выйти',exact:true}).click();await expect(dialog.getByText('Гость',{exact:true})).toBeVisible();
 await dialog.getByRole('button',{name:'Вход',exact:true}).click();
 await dialog.getByLabel('Логин').fill(username);await dialog.getByLabel('Пароль').fill('qa-password-123');await dialog.getByRole('button',{name:'Войти',exact:true}).click();
 await expect(dialog.getByText(username,{exact:true})).toBeVisible();
 await expect.poll(async()=>{const r=await page.request.get('/api/v1/account/session');return (await r.json()).workspace?.history?.length??0;}).toBeGreaterThan(0);
 await dialog.getByRole('button',{name:'Выйти',exact:true}).click();await expect(dialog.getByText('Гость',{exact:true})).toBeVisible();
 await dialog.getByLabel('Логин').fill('admin');await dialog.getByLabel('Пароль').fill('admin');await dialog.getByRole('button',{name:'Войти',exact:true}).click();await expect(dialog.getByText('admin',{exact:true})).toBeVisible();
 const first=await (await page.request.get('/api/v1/account/session')).json();
 const another=await browser.newContext();try{
  const p=await another.newPage();await p.goto(page.url());await expect(p.getByRole('heading',{name:'Рабочая область закупки'})).toBeVisible();
  const secondMenu=p.getByRole('button',{name:'Открыть меню'});if(await secondMenu.isVisible())await secondMenu.click();
  await p.getByRole('button',{name:'Личный кабинет'}).click();await p.getByLabel('Логин').fill('admin');await p.getByLabel('Пароль').fill('admin');await p.getByRole('button',{name:'Войти',exact:true}).click();await expect(p.getByRole('dialog').getByText('admin',{exact:true})).toBeVisible();
  const second=await(await p.request.get('/api/v1/account/session')).json();expect(second.user.id).not.toBe(first.user.id);
 }finally{await another.close();}
});


test('5 and 30 minute history filters use persisted timestamps and do not delete records',async({page})=>{
 await page.goto('/app');await expect(page.getByRole('heading',{name:'Рабочая область закупки'})).toBeVisible();
 const session=await(await page.request.get('/api/v1/account/session')).json();
 const history=[2,18,45].map(minutes=>({id:'age-'+minutes,kind:'draft',created_at:new Date(Date.now()-minutes*60000).toISOString(),title:'Заявка '+minutes+' минут',message:'Мука',mode:'basket',needs:[],source:'api'}));
 const workspace={mode:'basket',quote:null,needs:[],conversationContext:{items:[],pending_text:'',history:[]},chat:[{role:'assistant',text:'Тест'}],history,message:'',lastMessage:'',clarification:false};
 const result=await page.request.post('/api/v1/account/save',{headers:{Origin:new URL(page.url()).origin},data:{ownerId:session.user.id,revision:session.revision,workspace}});expect(result.ok()).toBeTruthy();
 await page.reload();await expect(page.getByRole('heading',{name:'Рабочая область закупки'})).toBeVisible();
 const menu=page.getByRole('button',{name:'Открыть меню'});if(await menu.isVisible())await menu.click();
 await page.getByRole('navigation',{name:'Разделы'}).getByRole('button',{name:'История',exact:true}).click();
 await expect(page.getByText('Заявка 45 минут',{exact:true})).toBeVisible();
 await page.getByLabel('Период истории').selectOption('5');
 await expect(page.getByText('Заявка 2 минут',{exact:true})).toBeVisible();await expect(page.getByText('Заявка 18 минут',{exact:true})).toHaveCount(0);
 await page.getByLabel('Период истории').selectOption('30');await expect(page.getByText('Заявка 18 минут',{exact:true})).toBeVisible();await expect(page.getByText('Заявка 45 минут',{exact:true})).toHaveCount(0);
 await page.getByLabel('Период истории').selectOption('all');await expect(page.getByText('Заявка 45 минут',{exact:true})).toBeVisible();
 const after=await(await page.request.get('/api/v1/account/session')).json();expect(after.workspace.history).toHaveLength(3);
});
