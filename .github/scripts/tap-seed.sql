-- TEMPORARY: an invented conversation for the tap trial.
insert into "PartnerSearchProfile"(id,"userId",styles,"danceRole","seekingRole",goal,"heightCm",region,"updatedAt")
 select gen_random_uuid(),id,'{LATIN}','BOTH','BOTH','COMPETITION',170,'Bretagne',now() from "User" where email in ('test.e2e@ffd.com','preuve.e2e@ffd.com') on conflict do nothing;
update "User" set "birthDate"='1995-05-05' where email in ('test.e2e@ffd.com','preuve.e2e@ffd.com');
insert into "PartnerSearchMatch"(id,"userAId","userBId")
 select '00000000-0000-4000-8000-0000000000aa',least(a.id,b.id),greatest(a.id,b.id) from "User" a,"User" b where a.email='test.e2e@ffd.com' and b.email='preuve.e2e@ffd.com';
insert into "PartnerSearchMessage"(id,"matchId","senderId",body)
 select gen_random_uuid(),'00000000-0000-4000-8000-0000000000aa',id,'Bonjour essai' from "User" where email='preuve.e2e@ffd.com';
