import { describe,expect,it } from "vitest";
import { assertRecoveryTarget } from "../scripts/recover-local-owner";

describe("local owner recovery isolation",()=>{
  const owner="synthetic-owner@lifehint.test";
  it("permits only the configured owner and exact local development project",()=>{
    expect(assertRecoveryTarget("postgresql://postgres:postgres@127.0.0.1:55322/postgres","lifehint-local",owner,owner)).toBe(owner);
    expect(()=>assertRecoveryTarget("postgresql://postgres:postgres@127.0.0.1:55332/postgres","lifehint-local",owner,owner)).toThrow("55322");
    expect(()=>assertRecoveryTarget("postgresql://postgres:postgres@127.0.0.1:55322/postgres","voysa",owner,owner)).toThrow("55322");
    expect(()=>assertRecoveryTarget("postgresql://postgres:postgres@remote.invalid:55322/postgres","lifehint-local",owner,owner)).toThrow("55322");
    expect(()=>assertRecoveryTarget("postgresql://postgres:postgres@127.0.0.1:55322/other","lifehint-local",owner,owner)).toThrow("55322");
  });
  it("requires explicit matching CLI confirmation and never defaults to a demo/user-supplied identity",()=>{
    expect(()=>assertRecoveryTarget("postgresql://postgres:postgres@localhost:55322/postgres","lifehint-local",owner,undefined)).toThrow("confirm-owner");
    expect(()=>assertRecoveryTarget("postgresql://postgres:postgres@localhost:55322/postgres","lifehint-local",undefined,owner)).toThrow("confirm-owner");
    expect(()=>assertRecoveryTarget("postgresql://postgres:postgres@localhost:55322/postgres","lifehint-local",owner,"other@synthetic.test")).toThrow("confirm-owner");
  });
});
