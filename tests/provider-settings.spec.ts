import { test, expect } from '@playwright/test';

test.use({ serviceWorkers: 'block' });
test('failed Garmin connection retains the masked input for a retry and clears it on success', async ({ page }) => {
  const profile={userId:'11111111-1111-4111-8111-111111111111',displayName:'Syntetisk tilkoblingstest',timeZone:'Europe/Oslo',isDemo:false,mfaEnabled:false,aiConsent:false,autoLog:false};
  let attempts=0;
  await page.route('**/api/**',async route=>{
    const endpoint=new URL(route.request().url()).pathname.slice(5);
    let data:unknown;
    if(endpoint==='session') data={user:{id:profile.userId,email:'synthetic@example.test'},profile,capabilities:{openai:false,garmin:false,frost:false},budget:null};
    else if(endpoint==='profile') data={profile,conditions:[],regimens:[],labResults:[],goals:[],preferences:[],archive:[]};
    else if(endpoint==='places') data={places:[],stays:[]};
    else if(endpoint==='events') data={events:[]};
    else if(endpoint==='connections') data={connections:[]};
    else if(endpoint==='connections/garmin'){
      attempts++;
      if(attempts===1) return route.fulfill({status:400,json:{error:{code:'GARMIN_KEY_REJECTED',message:'Garmin avviste nøkkelen. Kontroller at du bruker en aktiv Personal API-nøkkel fra Garmin Connect.'}}});
      data={id:'22222222-2222-4222-8222-222222222222',provider:'garmin',status:'connected',lastSyncedAt:null,error:null};
    } else return route.fulfill({status:404,json:{error:{message:'Synthetic endpoint unavailable'}}});
    await route.fulfill({json:{data}});
  });
  await page.goto('/me');
  await expect(page).toHaveURL(/\/settings$/);
  await page.getByRole('button',{name:'Tilkoblinger',exact:true}).click();
  const input=page.getByLabel('Personlig API-nøkkel',{exact:true});
  await input.fill('synthetic-personal-key');
  await expect(input).toHaveAttribute('type','password');
  await page.getByRole('button',{name:'Koble til Garmin',exact:true}).click();
  await expect(page.getByRole('alert').filter({hasText:'Garmin avviste nøkkelen'})).toBeVisible();
  await expect(input).toHaveValue('synthetic-personal-key');
  await page.getByRole('button',{name:'Koble til Garmin',exact:true}).click();
  await expect(input).toHaveValue('');
  expect(attempts).toBe(2);
});
