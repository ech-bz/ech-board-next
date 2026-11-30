use proc_macro2::TokenStream;
use quote::quote;
use syn::parse::{Parse, ParseStream};
use syn::{ItemEnum, LitByteStr, Type};

struct Args {
    magic: LitByteStr,
    legacy: Type,
}

impl Parse for Args {
    fn parse(input: ParseStream) -> syn::Result<Self> {
        let magic_key: syn::Ident = input.parse()?;
        if magic_key != "magic" {
            return Err(syn::Error::new_spanned(magic_key, "expected `magic`"));
        }
        input.parse::<syn::Token![=]>()?;
        let magic: LitByteStr = input.parse()?;
        input.parse::<syn::Token![,]>()?;
        let legacy_key: syn::Ident = input.parse()?;
        if legacy_key != "legacy" {
            return Err(syn::Error::new_spanned(legacy_key, "expected `legacy`"));
        }
        input.parse::<syn::Token![=]>()?;
        let legacy: Type = input.parse()?;
        Ok(Self { magic, legacy })
    }
}

pub fn expand(args: TokenStream, item: TokenStream) -> syn::Result<TokenStream> {
    let Args { magic, legacy } = syn::parse::Parser::parse2(Args::parse, args)?;
    let bytes = magic.value();
    if bytes.len() != 8 {
        return Err(syn::Error::new_spanned(
            &magic,
            "magic must be exactly 8 bytes",
        ));
    }
    if bytes[6] == 0 && bytes[7] == 0 {
        return Err(syn::Error::new_spanned(
            &magic,
            "magic bytes 6 and 7 must not both be zero: legacy server contexts start with a millisecond timestamp",
        ));
    }
    let structure: ItemEnum = syn::parse2(item)?;
    let name = structure.ident.clone();
    let mut versions = Vec::new();
    for (index, variant) in structure.variants.iter().enumerate() {
        let expected = index + 1;
        let version = match variant.ident.to_string().strip_prefix('V') {
            Some(text) => text.parse::<u32>().map_err(|_| {
                syn::Error::new_spanned(&variant.ident, "variant must be named `V<number>`")
            })?,
            None => {
                return Err(syn::Error::new_spanned(
                    &variant.ident,
                    "variant must be named `V<number>`",
                ));
            }
        };
        if version != expected as u32 {
            return Err(syn::Error::new_spanned(
                &variant.ident,
                "versions must start at V1 and have no gaps",
            ));
        }
        let syn::Fields::Unnamed(fields) = &variant.fields else {
            return Err(syn::Error::new_spanned(
                variant,
                "versions require `V<number>(Type)`",
            ));
        };
        if fields.unnamed.len() != 1 {
            return Err(syn::Error::new_spanned(
                variant,
                "versions require exactly one field",
            ));
        }
        let ty = fields.unnamed.first().expect("checked").ty.clone();
        let expected_type = format!("{}{}", name, variant.ident);
        let type_name = match &ty {
            syn::Type::Path(path) if path.qself.is_none() => path
                .path
                .segments
                .last()
                .map(|segment| segment.ident.to_string()),
            _ => None,
        };
        if type_name.as_deref() != Some(expected_type.as_str()) {
            return Err(syn::Error::new_spanned(
                &ty,
                format!("variant type must be `{expected_type}`"),
            ));
        }
        versions.push((variant.ident.clone(), ty));
    }
    if versions.is_empty() {
        return Err(syn::Error::new_spanned(
            &structure.ident,
            "at least one version is required",
        ));
    }
    let first_ident = versions[0].0.clone();
    let first_type = versions[0].1.clone();
    let last_ident = versions[versions.len() - 1].0.clone();
    let last_type = versions[versions.len() - 1].1.clone();
    let migrate_arms = (0..versions.len()).map(|index| {
        let ident = &versions[index].0;
        let mut steps = Vec::new();
        let mut current = index;
        while current + 1 < versions.len() {
            let next = &versions[current + 1].1;
            let argument = if current == index {
                quote! { value }
            } else {
                quote! { &value }
            };
            steps.push(quote! {
                let value = ::ech_board_entity::Upgrade::<#next>::upgrade(#argument)?;
            });
            current += 1;
        }
        let finish = if steps.is_empty() {
            quote! { ::core::clone::Clone::clone(value) }
        } else {
            quote! { value }
        };
        quote! {
            Self::#ident(value) => {
                #(#steps)*
                ::core::result::Result::Ok(Self::#last_ident(#finish))
            }
        }
    });
    let older_arms = || {
        versions[..versions.len() - 1]
            .iter()
            .map(|(ident, _)| {
                quote! { Self::#ident(_) => ::core::unreachable!("context value is migrated"), }
            })
            .collect::<Vec<_>>()
    };
    let older = older_arms();
    let older_mut = older_arms();
    Ok(quote! {
        #structure

        impl #name {
            pub fn encode(&self) -> ::std::vec::Vec<u8> {
                let mut bytes = #magic.to_vec();
                bytes.extend(::bcs::to_bytes(self).expect("context encodes"));
                bytes
            }

            pub fn decode(bytes: &[u8]) -> ::ech_board_entity::Result<Self> {
                if bytes.starts_with(#magic) {
                    let value: Self = ::bcs::from_bytes(&bytes[#magic.len()..])
                        .map_err(|error| ::ech_board_entity::EntityError::Decode(error.to_string()))?;
                    return value.migrate();
                }
                let legacy: #legacy = ::bcs::from_bytes(bytes)
                    .map_err(|error| ::ech_board_entity::EntityError::Decode(error.to_string()))?;
                let value = Self::#first_ident(#first_type::from(legacy));
                value.migrate()
            }

            pub fn migrate(&self) -> ::ech_board_entity::Result<Self> {
                match self {
                    #(#migrate_arms)*
                }
            }
        }

        impl ::core::convert::From<#last_type> for #name {
            fn from(value: #last_type) -> Self {
                Self::#last_ident(value)
            }
        }

        impl ::std::ops::Deref for #name {
            type Target = #last_type;

            fn deref(&self) -> &Self::Target {
                match self {
                    #(#older)*
                    Self::#last_ident(value) => value,
                }
            }
        }

        impl ::std::ops::DerefMut for #name {
            fn deref_mut(&mut self) -> &mut Self::Target {
                match self {
                    #(#older_mut)*
                    Self::#last_ident(value) => value,
                }
            }
        }
    })
}
