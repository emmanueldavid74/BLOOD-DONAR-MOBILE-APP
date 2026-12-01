<?php

function bbdmsPasswordVerify($plainPassword, $storedPassword)
{
    if (!is_string($plainPassword) || !is_string($storedPassword) || $storedPassword === '') {
        return false;
    }

    if (password_verify($plainPassword, $storedPassword)) {
        return true;
    }

    return preg_match('/^[a-f0-9]{32}$/i', $storedPassword) === 1
        && hash_equals(strtolower($storedPassword), md5($plainPassword));
}

function bbdmsPasswordNeedsRehash($storedPassword)
{
    return !is_string($storedPassword)
        || preg_match('/^[a-f0-9]{32}$/i', $storedPassword) === 1
        || password_needs_rehash($storedPassword, PASSWORD_DEFAULT);
}

function bbdmsPasswordHash($plainPassword)
{
    return password_hash($plainPassword, PASSWORD_DEFAULT);
}

