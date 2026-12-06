import { NextRequest,NextResponse } from 'next/server';

export function GET(request:NextRequest) {
  const preference=request.nextUrl.searchParams.get('set');
  const response=new NextResponse(null,{status:303,headers:{Location:'/'}});
  response.cookies.set('karigar_locale',preference==='hi'?'hi':'en',{path:'/',sameSite:'lax',maxAge:31536000});
  return response;
}
