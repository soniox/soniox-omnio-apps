# Node for this repo on Nix machines: `nix-shell`, then the npm commands from the README.
{ pkgs ? import <nixpkgs> { } }:
pkgs.mkShell {
  packages = [
    pkgs.nodejs_22
  ];
}
